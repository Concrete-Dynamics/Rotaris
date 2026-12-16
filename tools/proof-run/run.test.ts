/**
 * `pnpm proofs:run`: one build, then the proof suites several at a time. What is held here is the part that decides —
 * the arguments, the command a proof is run by, the pool and the summary; the launches themselves are the proofs' own.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MANUAL_ONLY, PROOFS, SMOKE } from '../proof-registry/registry.mjs';
import {
  EXCLUSIVE, NOT_UNATTENDED, UNFINISHED, boundedLog, commandFor, defaultJobs, failureSignature, gatePlan, hostSplit, hostSuite, hostSupport, isGreen,
  orderByDuration, parseArgs, plannerCommand, readPlan, requirementRule, runAll, runPool, splitSelector, summary, systemicReds, verdict, verdictLines,
} from './run.mjs';

const root = join(import.meta.dirname, '..', '..');
const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

describe('proofs:run — arguments', () => {
  it('reads the proofs, the plan, the jobs and the build switch, and keeps what it does not know', () => {
    expect(parseArgs(['mission-proof', 'todo-proof', '--jobs=4', '--no-build'])).toEqual({ ids: ['mission-proof', 'todo-proof'], plan: false, base: null, jobs: 4, build: false, smoke: false, full: false, reviewed: false, dryRun: false, help: false, unknown: [] });
    expect(parseArgs(['--plan', '--dry-run'])).toMatchObject({ plan: true, dryRun: true });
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

describe('proofs:run — reading the plan, which never turns a review into "no proof"', () => {
  /** A plan as `node tools/verify-plan/plan.mjs --json --strict` prints it. */
  const plan = (over: Record<string, unknown> = {}): string => JSON.stringify({
    base: 'b'.repeat(40), paths: [], gate: ['pnpm check'], tests: [], proofs: [], manual: [], views: [], areas: [], review: [], notes: [], unknown: [],
    citations: { unread: 'fixture' }, ...over,
  });

  it('plans with verify:plan as JSON, strict, against the base by its full id', () => {
    const base = 'a'.repeat(40);
    expect(plannerCommand(base)[0]).toMatch(/tools[\\/]verify-plan[\\/]plan\.mjs$/);
    expect(plannerCommand(base).slice(1)).toEqual(['--json', '--strict', `--base=${base}`]);
    expect(plannerCommand(null).slice(1)).toEqual(['--json', '--strict']);
  });

  it('takes the proofs of a plan with nothing to review, its base and the manual entries it named', () => {
    expect(readPlan({ status: 0, stdout: plan({ proofs: ['git-proof'], manual: ['live-run'] }), stderr: '' }))
      .toEqual({ ok: true, ids: ['git-proof'], base: 'b'.repeat(40), manual: ['live-run'] });
    expect(readPlan({ status: 0, stdout: plan({ paths: [{ path: 'docs/README.md' }] }), stderr: '' })).toMatchObject({ ok: true, ids: [] });
  });

  it('refuses a plan asking for review, even beside the proofs it names, naming each path and its reason', () => {
    const review = [{ path: 'packages/ui/src/git-flowish.ts', reason: 'ui package file with no specific rule' }];
    for (const status of [0, 2]) {
      const read = readPlan({ status, stdout: plan({ proofs: ['git-proof'], review }), stderr: '' });
      expect(read).toMatchObject({ ok: false, reason: expect.stringContaining('packages/ui/src/git-flowish.ts: ui package file with no specific rule') });
    }
    const unmapped = readPlan({ status: 2, stdout: plan({ unknown: ['no-such-area/x.ts'], review: [{ path: 'no-such-area/x.ts', reason: 'unmapped path' }] }), stderr: '' });
    expect(unmapped).toMatchObject({ ok: false, reason: expect.stringContaining('no-such-area/x.ts') });
  });

  it('a person who read the review may run the plan anyway, locally (--reviewed); the reading is the same otherwise', () => {
    const review = [{ path: 'packages/contracts/src/index.ts', reason: 'shared seam' }];
    expect(readPlan({ status: 2, stdout: plan({ proofs: ['git-proof'], review }), stderr: '' }, { reviewed: true })).toMatchObject({ ok: true, ids: ['git-proof'] });
    expect(readPlan({ status: 2, stdout: plan({ proofs: ['no-such-proof'], review }), stderr: '' }, { reviewed: true })).toMatchObject({ ok: false });
  });

  it('refuses unreadable output, an incomplete plan, a planner that failed, and an exit 2 that says nothing', () => {
    expect(readPlan({ status: 0, stdout: '{"proofs": [', stderr: '' })).toMatchObject({ ok: false, reason: expect.stringMatching(/unreadable/) });
    expect(readPlan({ status: 0, stdout: JSON.stringify({ proofs: ['git-proof'] }), stderr: '' })).toMatchObject({ ok: false, reason: expect.stringMatching(/incomplete/) });
    expect(readPlan({ status: 0, stdout: plan({ review: 'none' }), stderr: '' })).toMatchObject({ ok: false, reason: expect.stringMatching(/incomplete/) });
    expect(readPlan({ status: 0, stdout: plan({ proofs: [7] }), stderr: '' })).toMatchObject({ ok: false, reason: expect.stringMatching(/incomplete/) });
    expect(readPlan({ status: 1, stdout: '', stderr: 'verify-plan: no ref' })).toMatchObject({ ok: false, reason: expect.stringMatching(/exited 1: verify-plan: no ref/) });
    expect(readPlan({ status: null, stdout: '', stderr: '' })).toMatchObject({ ok: false });
    expect(readPlan({ status: 2, stdout: plan({ proofs: ['git-proof'] }), stderr: '' })).toMatchObject({ ok: false, reason: expect.stringMatching(/exited 2/) });
  });

  it('refuses a plan naming a proof the registry does not know, or one that is never run unattended', () => {
    expect(readPlan({ status: 0, stdout: plan({ proofs: ['no-such-proof'] }), stderr: '' })).toMatchObject({ ok: false, reason: expect.stringMatching(/no-such-proof/) });
    for (const id of ['live-run', 'slice-proof', 'ui-audit', 'ui-review']) {
      expect(readPlan({ status: 0, stdout: plan({ proofs: [id] }), stderr: '' }), id).toMatchObject({ ok: false, reason: expect.stringContaining(id) });
    }
  });
});

describe('proofs:run — what an unattended run can do on this host (unsupported is never skipped)', () => {
  it('git-proof runs on Linux with nothing to install', () => {
    expect(hostSupport(['git-proof'], { platform: 'linux' })).toEqual({ prerequisites: [], unsupported: [] });
  });

  it('a proof needing the code-intelligence bundle names it as a prerequisite, once', () => {
    expect(hostSupport(['code-intel-proof', 'init-proof'], { platform: 'linux' })).toEqual({ prerequisites: ['code-intelligence bundle'], unsupported: [] });
  });

  it('a proof for other hosts is unsupported here, with the hosts it runs on', () => {
    const { unsupported } = hostSupport(['git-proof', 'portable-proof', 'linux-acceptance-proof'], { platform: 'win32' });
    expect(unsupported.map((u: { id: string }) => u.id)).toEqual(['portable-proof', 'linux-acceptance-proof']);
    expect(unsupported[0]!.reason).toMatch(/linux, darwin only, not win32/);
  });

  it('a proof that needs a built package is unsupported until one exists, since an unattended run builds none', () => {
    expect(hostSupport(['linux-acceptance-proof'], { platform: 'linux', packageBuilt: false }).unsupported[0]).toMatchObject({ id: 'linux-acceptance-proof', reason: expect.stringMatching(/installed Debian package .*an unattended run builds no package/) });
    expect(hostSupport(['linux-acceptance-proof'], { platform: 'linux', packageBuilt: true }).unsupported).toEqual([]);
  });

  it('an endpoint, an id the registry does not know and a requirement no rule reads are unsupported', () => {
    expect(hostSupport(['slice-proof'], { platform: 'linux' }).unsupported).toHaveLength(1);
    expect(hostSupport(['no-such-proof'], { platform: 'linux' }).unsupported[0]!.reason).toMatch(/registry/);
    const registry = [{ id: 'odd-proof', platforms: ['linux'], requires: ['a cup of tea'], flags: [] }];
    expect(hostSupport(['odd-proof'], { platform: 'linux', registry }).unsupported[0]!.reason).toMatch(/no rule reads "a cup of tea"/);
  });

  it('every requirement the registry holds has a rule, so a new one cannot pass unread', () => {
    expect(PROOFS.flatMap((p) => p.requires).filter((r) => requirementRule(r).kind === 'unknown')).toEqual([]);
  });

  it('what is never run unattended is the registry\'s: its manual entries and every entry that is no proof', () => {
    expect([...NOT_UNATTENDED].sort()).toEqual(['live-run', 'slice-proof', 'ui-audit', 'ui-review']);
    for (const id of MANUAL_ONLY) expect(NOT_UNATTENDED).toContain(id);
  });
});

/** A start that records how many proofs were running when each began, and settles on the next turn. */
const recorder = (reds: Record<string, number[]> = {}) => {
  let running = 0;
  const seen: Array<{ id: string; mode: string; beside: number }> = [];
  const runs: Record<string, number> = {};
  const start = (id: string, mode: string) => new Promise<{ status: number; signal: null }>((settle) => {
    seen.push({ id, mode, beside: running });
    running += 1;
    const attempt = runs[id] ?? 0;
    runs[id] = attempt + 1;
    setImmediate(() => { running -= 1; settle({ status: reds[id]?.[attempt] ?? 0, signal: null }); });
  });
  return { seen, start };
};

describe('proofs:run — a proof that rewrites the tree runs alone, after every other', () => {
  it('the registry names directive-proof exclusive: it moves the register aside and regenerates the symbols', () => {
    expect(EXCLUSIVE).toEqual(['directive-proof']);
  });

  it('runs the others side by side, then the red again alone, then the exclusive one with nothing beside it', async () => {
    const { seen, start } = recorder({ b: [1, 0] });
    const results = await runAll({ ids: ['a', 'directive-proof', 'b', 'c'], jobs: 3, start });
    expect(seen.map((s) => `${s.id}:${s.mode}`)).toEqual(['a:beside', 'b:beside', 'c:beside', 'b:alone', 'directive-proof:exclusive']);
    expect(seen.filter((s) => s.mode !== 'beside').every((s) => s.beside === 0)).toBe(true);
    expect(results.map((r) => r.id)).toEqual(['a', 'directive-proof', 'b', 'c']);
    expect(results.find((r) => r.id === 'b')?.alone?.status).toBe(0);
    expect(results.find((r) => r.id === 'directive-proof')).toMatchObject({ status: 0, exclusive: true });
    expect(results.every(isGreen)).toBe(true);
  });

  it('a red exclusive proof is not run again — it already ran alone — and stays red', async () => {
    const { seen, start } = recorder({ 'directive-proof': [1, 0] });
    const results = await runAll({ ids: ['directive-proof', 'a'], jobs: 2, start });
    expect(seen.filter((s) => s.id === 'directive-proof')).toHaveLength(1);
    expect(isGreen(results[0]!)).toBe(false);
    expect(summary(results, 1_000)).toContain('proofs:run: red: directive-proof');
  });

  it('with one job, or one proof beside nothing, the reds are not run a second time: they already ran alone', async () => {
    const one = recorder({ a: [1, 0] });
    expect(isGreen((await runAll({ ids: ['a', 'b'], jobs: 1, start: one.start }))[0]!)).toBe(false);
    expect(one.seen.map((s) => `${s.id}:${s.mode}`)).toEqual(['a:beside', 'b:beside']);
    const single = recorder({ a: [1, 0] });
    await runAll({ ids: ['a', 'directive-proof'], jobs: 4, start: single.start });
    expect(single.seen.map((s) => `${s.id}:${s.mode}`)).toEqual(['a:beside', 'directive-proof:exclusive']);
  });

  it('a systemic failure is not retried alone and stays red; the exclusive proof still runs, alone', async () => {
    const { seen, start } = recorder({ a: [1, 0], b: [1, 0] });
    let asked: { total: number; reds: string[] } | null = null;
    const results = await runAll({ ids: ['a', 'b', 'c', 'directive-proof'], jobs: 3, start, systemic: (reds, total) => { asked = { total, reds: reds.map((r) => r.id) }; return true; } });
    expect(asked).toEqual({ total: 3, reds: ['a', 'b'] });
    expect(seen.map((s) => `${s.id}:${s.mode}`)).toEqual(['a:beside', 'b:beside', 'c:beside', 'directive-proof:exclusive']);
    expect(results.filter((r) => r.systemic).map((r) => r.id)).toEqual(['a', 'b']);
    expect(results.filter((r) => !isGreen(r)).map((r) => r.id)).toEqual(['a', 'b']);
    expect(verdict({ planned: ['a', 'b', 'c', 'directive-proof'], results })).toMatchObject({ ok: false, red: ['a', 'b'] });
    expect(summary(results, 1_000)).toContain('systemic: not re-run alone');
  });

  it('a stop asked for starts nothing more: not the next proof, not the second reading, not the exclusive one', async () => {
    const { seen, start } = recorder({ a: [1, 0] });
    let stop = false;
    const results = await runAll({ ids: ['a', 'b', 'c', 'directive-proof'], jobs: 1, start: (id, mode) => { stop = true; return start(id, mode); }, stopped: () => stop });
    expect(seen.map((s) => s.id)).toEqual(['a']);
    expect(results.map((r) => r.id)).toEqual(['a']);
  });
});

describe('proofs:run — the verdict: green only for every planned proof, once, well-formed and green, uninterrupted', () => {
  const green = (id: string) => ({ id, status: 0, signal: null, durationMs: 1_000 });
  const red = (id: string) => ({ id, status: 1, signal: null, durationMs: 1_000 });

  it('every planned proof once and green is green — through the very phases the run uses', async () => {
    const results = await runAll({ ids: ['git-proof', 'directive-proof'], jobs: 2, start: async () => ({ status: 0, signal: null }) });
    const v = verdict({ planned: ['git-proof', 'directive-proof'], results });
    expect(v).toEqual({ ok: true, interrupted: null, missing: [], repeated: [], unplanned: [], broken: [], red: [] });
    expect(verdictLines(v)).toEqual([]);
  });

  it('red beside the others and green alone is green; red alone is not', () => {
    expect(verdict({ planned: ['a'], results: [{ ...red('a'), alone: { status: 0, signal: null, durationMs: 1 } }] }).ok).toBe(true);
    expect(verdict({ planned: ['a'], results: [{ ...red('a'), alone: { status: 1, signal: null, durationMs: 1 } }] })).toMatchObject({ ok: false, red: ['a'] });
  });

  it('interrupted: the exclusive proof never ran, the rest green — not green, and it says both', async () => {
    let signalled = false;
    const results = await runAll({ ids: ['git-proof', 'directive-proof'], jobs: 2, start: async () => { signalled = true; return { status: 0, signal: null }; }, stopped: () => signalled });
    expect(results.map((r) => r.id)).toEqual(['git-proof']);
    expect(results.every(isGreen)).toBe(true);
    const v = verdict({ planned: ['git-proof', 'directive-proof'], results, interrupted: 'SIGTERM' });
    expect(v).toMatchObject({ ok: false, interrupted: 'SIGTERM', missing: ['directive-proof'] });
    expect(verdictLines(v).join('\n')).toMatch(/interrupted by SIGTERM[\s\S]*no result for directive-proof/);
  });

  it('a run that never reached its end (killed, its file written mid-run) is not green, however green its results', () => {
    const v = verdict({ planned: ['a'], results: [green('a')], interrupted: UNFINISHED });
    expect(v.ok).toBe(false);
    expect(verdictLines(v)).toEqual([expect.stringMatching(/did not reach its end/)]);
  });

  it('interrupted before anything finished, or with every result green, is never green', () => {
    expect(verdict({ planned: ['git-proof'], results: [], interrupted: 'SIGINT' })).toMatchObject({ ok: false, missing: ['git-proof'] });
    expect(verdict({ planned: ['a'], results: [green('a')], interrupted: 'SIGTERM' }).ok).toBe(false);
  });

  it('a missing, a repeated, an unplanned result and a planned id named twice are not green', () => {
    expect(verdict({ planned: ['a', 'b'], results: [green('a')] })).toMatchObject({ ok: false, missing: ['b'] });
    expect(verdict({ planned: ['a'], results: [green('a'), green('a')] })).toMatchObject({ ok: false, repeated: ['a'] });
    expect(verdict({ planned: ['a'], results: [green('a'), green('b')] })).toMatchObject({ ok: false, unplanned: ['b'] });
    expect(verdict({ planned: ['a', 'a'], results: [green('a')] })).toMatchObject({ ok: false, repeated: ['a'] });
  });

  it('a malformed result is never green, however green it looks', () => {
    const broken = [
      { id: 'a', status: '0', signal: null, durationMs: 1 },
      { id: 'a', status: 0, signal: null },
      { id: 'a', status: 0, signal: 'SIGTERM', durationMs: 1 },
      { id: 'a', status: 0, signal: null, durationMs: 1, alone: { status: 0 } },
      { id: 'a', status: 0.5, signal: null, durationMs: 1 },
      { id: 'a', status: 0, signal: null, durationMs: -1 },
    ];
    for (const r of broken) expect(verdict({ planned: ['a'], results: [r] }), JSON.stringify(r)).toMatchObject({ ok: false, broken: ['a'] });
    expect(verdict({ planned: ['a'], results: [null, green('a')] })).toMatchObject({ ok: false, broken: ['result 1 (no id)'] });
  });

  it('a proof that could not be started (no status, no signal) is red, not broken; a signalled one is red', () => {
    expect(verdict({ planned: ['a'], results: [{ id: 'a', status: null, signal: null, durationMs: 0 }] })).toMatchObject({ ok: false, red: ['a'], broken: [] });
    expect(verdict({ planned: ['a'], results: [{ id: 'a', status: null, signal: 'SIGTERM', durationMs: 5 }] })).toMatchObject({ ok: false, red: ['a'] });
  });

  it('a plan of no proof with no result owed nothing, and is green', () => {
    expect(verdict({ planned: [], results: [] }).ok).toBe(true);
    expect(verdict({ planned: [], results: [green('a')] })).toMatchObject({ ok: false, unplanned: ['a'] });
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

  it('names an exclusive proof as one that ran alone by design', () => {
    expect(summary([{ id: 'directive-proof', status: 0, signal: null, durationMs: 9_000, exclusive: true }], 9_000)).toContain('green  directive-proof  9s  (exclusive, alone)');
  });
});
