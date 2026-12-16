/**
 * RQ-20261216-K5ETNZ (PD-STARTUP-013 revision 2; ADR-0066's note of 2026-12-16) — the criteria linux-acceptance-proof
 * reads from its five independent launches (`linux-acceptance.mjs`): AC-2's median and strict readings, AC-4's
 * hand-over, and the renderer-sandbox reading taken on every launch, each of which fails when its evidence is missing.
 * Nothing here launches anything: the launches are records as `launch` writes them, and the one structural test reads
 * `launch`'s source for the order of its reads.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as la from './linux-acceptance.mjs';

type Launch = la.Launch;
const HERE = import.meta.dirname;
const sandbox = (held = true) => ({ held, problems: held ? [] : ['the launch holds no renderer process'], root: 1, processes: 4 });
const solo = (firstPaintMs: number | null, over: Partial<Launch> = {}): Launch => ({
  firstPaintMs, claimedAfterMs: firstPaintMs === null ? null : 300, load1: 0.4, sandbox: sandbox(), status: null, signal: 'SIGTERM',
  endedAtItsBound: true, log: '[main 2026-12-16T12:00:00.000Z] main window 1 shown', second: null, ...over,
});
const handedOver = (over: Partial<NonNullable<Launch['second']>> = {}) => ({ afterMs: 7_000, status: 0, overran: null, elapsedMs: 300, log: 'second instance: handed to the holder', ...over });
const good = (): Launch[] => [
  solo(900, { log: '… main window 1 shown\n… instance claimed\n… hand-over surfaced window 1', second: handedOver() }),
  solo(400), solo(380), solo(410), solo(395),
];

describe('the criteria read from five launches', () => {
  it('hold for five painted, sandboxed launches with the second handed over, and report every launch', () => {
    const c = la.criteriaOf(good());
    expect(c['AC-2']).toMatchObject({ held: true, strictHeld: true, medianMs: 400, maxMs: 900, boundMs: 5_000, firstLaunchClaimedAfterMs: 300 });
    expect(c['AC-2'].launches.map((l) => l.launch)).toEqual([1, 2, 3, 4, 5]);
    expect(c['AC-4']).toMatchObject({ held: true, secondExit: 0, secondAfterMs: 7_000, secondClaimedAnInstance: false, firstLoggedTheHandOver: true });
    expect(c['renderer-sandbox']).toMatchObject({ held: true, problems: [] });
    expect(c['renderer-sandbox'].launches.map((l) => l.launch)).toEqual([1, 2, 3, 4, 5]);
    expect(c['renderer-sandbox'].limits).toMatch(/not a guarantee.*each of the 5 launches/);
  });
  it('AC-2: a launch with no first paint leaves no median; one slow launch fails only the strict reading', () => {
    const missing = good().map((l, i) => (i === 3 ? { ...l, firstPaintMs: null } : l));
    expect(la.criteriaOf(missing)['AC-2']).toMatchObject({ held: false, strictHeld: false, medianMs: null, maxMs: null });
    const slow = good().map((l, i) => (i === 0 ? { ...l, firstPaintMs: 7_517 } : l));
    expect(la.criteriaOf(slow)['AC-2']).toMatchObject({ held: true, strictHeld: false, medianMs: 400, maxMs: 7_517 });
    const median = good().map((l, i) => (i > 1 ? { ...l, firstPaintMs: 5_001 } : l));
    expect(la.criteriaOf(median)['AC-2']).toMatchObject({ held: false, medianMs: 5_001 });
  });
  it('the renderer-sandbox reading fails on any launch whose reading is missing or not held, and on fewer than five launches', () => {
    const unread = good().map((l, i) => (i === 2 ? { ...l, sandbox: null } : l));
    expect(la.criteriaOf(unread)['renderer-sandbox']).toMatchObject({ held: false, problems: ['launch 3: no reading was taken'] });
    const refused = good().map((l, i) => (i === 4 ? { ...l, sandbox: sandbox(false) } : l));
    expect(la.criteriaOf(refused)['renderer-sandbox']).toMatchObject({ held: false, problems: ['launch 5: the launch holds no renderer process'] });
    const four = good().slice(0, 4);
    expect(la.criteriaOf(four)['renderer-sandbox']).toMatchObject({ held: false, problems: ['4 launches were read, not 5'] });
    expect(la.criteriaOf(four)['AC-2'].held).toBe(false);
    expect(la.criteriaOf([])['renderer-sandbox'].held).toBe(false);
  });
  it('AC-4 fails without a second launch, when it claims an instance, exits otherwise or overran, or the first logs no hand-over', () => {
    const withSecond = (second: Launch['second'], log?: string) => good().map((l, i) => (i === 0 ? { ...l, second, ...(log === undefined ? {} : { log }) } : l));
    expect(la.criteriaOf(withSecond(null))['AC-4'].held).toBe(false);
    expect(la.criteriaOf(withSecond(handedOver({ log: 'instance claimed' })))['AC-4']).toMatchObject({ held: false, secondClaimedAnInstance: true });
    expect(la.criteriaOf(withSecond(handedOver({ status: 1 })))['AC-4'].held).toBe(false);
    expect(la.criteriaOf(withSecond(handedOver({ overran: { timeoutMs: 10_000 } })))['AC-4'].held).toBe(false);
    expect(la.criteriaOf(withSecond(handedOver(), 'main window 1 shown'))['AC-4']).toMatchObject({ held: false, firstLoggedTheHandOver: false });
  });
  it('names Ubuntu 24.04 x86_64 alone as the target on which the AppImage is deferred', () => {
    expect(la.ubuntu2404x64({ id: 'ubuntu', versionId: '24.04', arch: 'x64' })).toBe(true);
    for (const host of [
      { id: 'ubuntu', versionId: '26.04', arch: 'x64' }, { id: 'ubuntu', versionId: '22.04', arch: 'x64' },
      { id: 'ubuntu', versionId: '24.04', arch: 'arm64' }, { id: 'debian', versionId: '12', arch: 'x64' }, { id: null, versionId: null, arch: 'x64' },
    ]) expect(la.ubuntu2404x64(host), JSON.stringify(host)).toBe(false);
  });
  it('reads a log line\'s time from the main process\'s own stamp, and nothing from a line without one', () => {
    expect(la.stamp('x\n[main 2026-12-16T12:00:01.500Z] main window 1 shown', /main window 1 shown/)).toBe(Date.parse('2026-12-16T12:00:01.500Z'));
    expect(la.stamp('main window 1 shown', /main window 1 shown/)).toBeNull();
    expect(la.painted(good())).toBe(5);
  });
});

describe('the launch', () => {
  it('reads /proc for its own pid as the invoking user while it is up, past the bound, before the second launch and before awaiting itself', () => {
    const text = readFileSync(join(HERE, 'linux-acceptance.mjs'), 'utf8');
    const body = text.slice(text.indexOf('export async function launch('));
    const spawned = body.search(/const running = spawnBounded\(command, args, \{ timeoutMs, env, onSpawn: \(child\) => \{ pid = child\.pid \?\? null; \} \}\);/);
    const waited = body.search(/await sleep\(SANDBOX_READ_AT_MS\);/);
    const read = body.search(/const sandbox = rendererSandboxEvidence\(readProcEntries\(\), pid, \{ uid \}\);/);
    const second = body.search(/const r = await spawnBounded\(command, args, \{ timeoutMs: SECOND_LAUNCH_MS, env \}\);/);
    const own = body.search(/const r = await running;/);
    for (const at of [spawned, waited, read, second, own]) expect(at).toBeGreaterThan(0);
    expect(waited).toBeGreaterThan(spawned);
    expect(read).toBeGreaterThan(waited);
    expect(second).toBeGreaterThan(read);
    expect(own).toBeGreaterThan(second);
    expect(la.SANDBOX_READ_AT_MS).toBeGreaterThan(la.FIRST_PAINT_BOUND_MS);
    expect(la.SANDBOX_READ_AT_MS).toBeLessThan(Math.min(la.SECOND_LAUNCH_AT_MS, la.SOLO_LAUNCH_MS));
    expect(la.LAUNCHES).toBe(5);
  });
});
