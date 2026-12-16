/**
 * What the pull request's Linux proof job found wrong in seven proofs' fixtures on its first run (2026-12-16), held on the
 * scripts' text so none returns unseen, as `git-proof-fixture.test.ts` holds git-proof's:
 *
 * - a scratch profile is a first launch, and since `cbd3526d` the first-launch theme dialog is a modal over the shell even
 *   with the first-run setup held off. `config-proof`'s Settings presses, `exit-trace-proof`'s dialog count and composer,
 *   `init-proof`'s setup dialog, `settings-proof`'s pages, `updater-proof`'s typed prompt and `workspace-proof`'s chip
 *   click all met it. Each answers it in the profile's own preference store before the launch that reads it
 *   (`lib/theme-answered.mjs`); `onboarding-proof`, which measures the first launch itself, does not;
 * - `onboarding-proof` read the log once for the open's initialization decision, 10 ms before main wrote it.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPTS = import.meta.dirname;
const script = (name: string) => readFileSync(join(SCRIPTS, `${name}.mjs`), 'utf8');
const IMPORT = 'import { answerThemeQuestion } from \'./lib/theme-answered.mjs\';';
/** The source of the function declared as `head` (its signature line), up to the next top-level declaration. */
const fn = (source: string, head: string) => {
  const at = source.indexOf(head);
  expect(at, `${head} is declared`).toBeGreaterThan(0);
  const end = source.slice(at + head.length).search(/\n(?:async function|function|const|let|\/\*\*|\/\/ ──)/);
  return source.slice(at, end < 0 ? undefined : at + head.length + end);
};
const before = (source: string, first: string, second: string) => {
  const a = source.indexOf(first);
  const b = source.indexOf(second);
  expect(a, first).toBeGreaterThan(0);
  expect(b, second).toBeGreaterThan(0);
  expect(a, `${first} comes before ${second}`).toBeLessThan(b);
};

describe('the proofs that measure the shell answer the first-launch theme question first', () => {
  it.each(['config-proof', 'init-proof'])('%s answers it in every scenario\'s store, the one each of its launches names', (name) => {
    const source = script(name);
    expect(source).toContain(IMPORT);
    const scenario = fn(source, 'function scenario(');
    before(scenario, 'const preferences = join(root, \'preferences\');', 'answerThemeQuestion(preferences);');
    expect(scenario).toMatch(/return \{[^}]*\bpreferences\b/);
    const launch = fn(source, 'async function launch(');
    expect(launch).toContain('proofIsolationEnv({ local: s.local, preferences: s.preferences })');
    // config-proof's two driven launches (runtime-save, discard) read the same store: `startApp` names its root's `preferences`.
    const calls = source.match(/startApp\(\{[^}]*\}/g) ?? [];
    expect(calls).toHaveLength(name === 'config-proof' ? 2 : 0);
    for (const call of calls) expect(call).toMatch(/root: (s\d+)\.root/);
  });

  it('settings-proof seeds each profile once, never when reopening it', () => {
    const source = script('settings-proof');
    expect(source).toContain(IMPORT);
    const launch = fn(source, 'async function launch(');
    expect(launch).not.toContain('answerThemeQuestion(');
    expect(launch).toContain('proofIsolationEnv({ local, preferences })');
    const profiles = [...source.matchAll(/const (\w*[pP]references) = join\(\w+, 'preferences'\);/g)];
    expect(profiles).toHaveLength(6);
    for (const [declaration, name] of profiles) expect(source).toContain(declaration + '\nanswerThemeQuestion(' + name + ');');
  });

  it('exit-trace-proof launches every scenario through the one start that answers it', () => {
    const source = script('exit-trace-proof');
    expect(source).toContain(IMPORT);
    const launch = fn(source, 'function launch(options)');
    before(launch, 'answerThemeQuestion(join(options.root, \'preferences\'));', 'return startApp(options);');
    expect(source.match(/await startApp\(/g) ?? []).toEqual([]);
    expect((source.match(/await launch\(\{ root: /g) ?? []).length).toBeGreaterThanOrEqual(10);
  });

  it('workspace-proof seeds the theme answer beside the scenario preferences in a single write', () => {
    const source = script('workspace-proof');
    expect(source).toContain(IMPORT);
    const launch = fn(source, 'async function launch(');
    before(launch, "answerThemeQuestion(join(root, 'preferences'), preferences);", 'await startApp({');
    expect(source.match(/await startApp\(/g) ?? []).toHaveLength(1);
  });

  it('updater-proof\'s stage 2 capture launch names a store holding the answer', () => {
    const source = script('updater-proof');
    expect(source).toContain(IMPORT);
    const stage2 = source.slice(source.indexOf('const stage2 = join(output, \'children\');'), source.indexOf('const launchLog ='));
    before(stage2, 'answerThemeQuestion(stage2Preferences);', 'await spawnBounded(electron');
    expect(stage2).toContain('proofIsolationEnv({ profileRoot: stage2, local, preferences: stage2Preferences })');
    expect(stage2).toContain('ROTARIS_CAPTURE_PROMPT:');
  });
});

describe('onboarding-proof keeps the real first launch', () => {
  const source = script('onboarding-proof');

  it('answers no first-launch question in its fixture', () => {
    expect(source).not.toContain('theme-answered');
    // PD-WORKSPACE-010 revision 3: one seeded profile stands for a profile from before it, whose theme question was never
    // answered, so the key appears there as `false` and only so; nothing seeds it answered, and the first launch's own
    // profile is seeded with nothing at all.
    expect(source).not.toMatch(/'appearance\/themeChosen': true/);
    const seeds = [...source.matchAll(/'appearance\/themeChosen': (\w+)/g)].map((m) => m[1]);
    expect(seeds).toEqual(['false']);
    expect(source).not.toMatch(/seedPreferences\(profile\b/);
  });

  it('waits for the open\'s initialization decision before judging clause 6, never one read of the log', () => {
    const clause6 = source.slice(source.indexOf('// 5. no project'), source.indexOf('(clause 6)'));
    before(clause6, 'await until(() => logOf(started)', 'const init = ');
    expect(clause6).toContain('holds no Git repository, so .* waits for Initialize Project|initialization: running ');
    expect(clause6).not.toMatch(/const init = logOf\(started\);/);
    // The assertion itself is unchanged: the waiting line, and no background run.
    expect(source).toContain('/holds no Git repository, so .* waits for Initialize Project/.test(init) && !/initialization: running /.test(init)');
  });
});
