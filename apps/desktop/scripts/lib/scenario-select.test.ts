/**
 * `lib/scenario-select.mjs`: what `--only=<scenario>[,…]` takes (the named scenarios and what they declare), the order they
 * run in, the partial label, and the timing split between a launch and the headless remainder.
 */
import { describe, expect, it } from 'vitest';
import { createScenarios, listing, parseOnly, resolveScenarios } from './scenario-select.mjs';

const specs = [
  { name: 'painted' },
  { name: 'create', closedBy: 'delete' },
  { name: 'isolated' },
  { name: 'ahead', needs: ['isolated'] },
  { name: 'delete', needs: ['create'] },
  { name: 'relaunch', needs: ['painted'] },
  { name: 'plain' },
];

describe('scenario selection', () => {
  it('reads the list after `--only=`, and refuses one that names nothing', () => {
    expect(parseOnly(undefined)).toBeNull();
    expect(parseOnly('--only=painted, plain')).toEqual(['painted', 'plain']);
    expect(() => parseOnly('--only=')).toThrow(/names no scenario/);
  });

  it('runs everything, whole, when nothing is selected', () => {
    expect(resolveScenarios(specs, null)).toMatchObject({ names: specs.map((s) => s.name), pulled: [], partial: false });
  });

  it('adds what a scenario needs and what closes it, in declaration order, and says what it pulled in', () => {
    expect(resolveScenarios(specs, ['ahead'])).toMatchObject({ names: ['isolated', 'ahead'], pulled: ['isolated'], partial: true });
    expect(resolveScenarios(specs, ['relaunch', 'plain'])).toMatchObject({ names: ['painted', 'relaunch', 'plain'], pulled: ['painted'] });
    // Selecting the scenario that leaves state also takes the one that restores it, so no neighbour reads the leftover.
    expect(resolveScenarios(specs, ['create']).names).toEqual(['create', 'delete']);
    expect(resolveScenarios(specs, ['delete']).names).toEqual(['create', 'delete']);
  });

  it('refuses a name the script does not have, naming the ones it does', () => {
    expect(() => resolveScenarios(specs, ['nope'])).toThrow(/--only takes painted, create, isolated.*got nope/);
  });

  it('refuses a declaration whose prerequisite is missing, later, or whose closer is earlier', () => {
    expect(() => resolveScenarios([{ name: 'a', needs: ['b'] }, { name: 'b' }], null)).toThrow(/needs b/);
    expect(() => resolveScenarios([{ name: 'a', needs: ['x'] }], null)).toThrow(/needs x/);
    expect(() => resolveScenarios([{ name: 'a' }, { name: 'b', closedBy: 'a' }], null)).toThrow(/closed by a/);
    expect(() => resolveScenarios([{ name: 'a' }, { name: 'a' }], null)).toThrow(/declared twice/);
  });

  it('lists each scenario with its prerequisite and its closer', () => {
    expect(listing(specs).split('\n')).toEqual(['painted', 'create  (pulls in delete)', 'isolated', 'ahead  (needs isolated)', 'delete  (needs create)', 'relaunch  (needs painted)', 'plain']);
  });
});

describe('scenario runs', () => {
  const clock = () => { let t = 0; return { now: () => t, advance: (ms: number) => { t += ms; } }; };

  it('skips what is not selected, times what runs, and splits the launch from the headless remainder', async () => {
    const time = clock();
    const lines: string[] = [];
    const run = createScenarios({ specs, only: ['ahead'], now: time.now, log: (l) => lines.push(l) });
    expect(lines[0]).toMatch(/PARTIAL run — isolated, ahead of 7 \(pulled in by their declarations: isolated\); not a pass of the whole proof/);
    const ran: string[] = [];
    for (const { name } of specs) {
      await run.run(name, async () => {
        ran.push(name);
        await run.expensive(async () => time.advance(9_000));
        time.advance(1_000);
      });
    }
    expect(ran).toEqual(['isolated', 'ahead']);
    expect(run.report()).toMatchObject({
      partial: true, selected: ['isolated', 'ahead'], pulled: ['isolated'],
      scenarios: [{ name: 'isolated', status: 'passed', ms: 10_000, launchMs: 9_000, headlessMs: 1_000 }, { name: 'ahead', ms: 10_000 }],
    });
    expect(lines.at(-1)).toBe('scenario ahead: passed in 10.0s (launch 9.0s, headless 1.0s)');
    expect(run.has('painted')).toBe(false);
  });

  it('records a failure with its first line and rethrows it, so a red is never swallowed', async () => {
    const run = createScenarios({ specs, only: null, log: () => undefined });
    await expect(run.run('painted', async () => { throw new Error('the divider did not move\nsecond line'); })).rejects.toThrow('the divider did not move');
    expect(run.report().scenarios).toMatchObject([{ name: 'painted', status: 'failed', error: 'the divider did not move' }]);
    expect(run.report().partial).toBe(false);
  });

  it('refuses to run a name that was never declared', async () => {
    const run = createScenarios({ specs, only: null, log: () => undefined });
    await expect(run.run('typo', async () => undefined)).rejects.toThrow(/not a declared scenario/);
  });
});
