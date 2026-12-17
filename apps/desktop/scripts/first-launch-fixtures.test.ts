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
 *
 * Its first run of the run, Tools, Composer and Driver suites (pull request #208, CI run 49888303683) then found 28 more
 * red behind the same dialog: every one drives a fresh profile's main window and none answered it
 * (`docs/archive/defects/twenty-eight-proofs-drive-a-fresh-profile-behind-the-first-launch-theme-dialog-and-never-answer-it.md`).
 * Each now answers it once per fresh profile, before the first launch that reads that profile's store.
 *
 * Since PD-WORKSPACE-010 revision 3 (2026-12-16) the dialog is gone: the theme is chosen in the first-launch setup, which
 * every proof launch holds off, and `appearance/themeChosen` is neither read nor written. The seeds are inert; they stay
 * held here so a fixture keeps seeding its profile once, before the launch that reads it.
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

/** The 28 proofs the run, Tools, Composer and Driver suites found behind the dialog on their first CI run (2026-12-16). */
const DRIVING = [
  'approvals-proof', 'artifacts-proof', 'chat-controls-proof', 'checkpoint-proof', 'code-intel-proof', 'composer-proof',
  'compression-proof', 'continuation-proof', 'delegation-proof', 'dictation-proof', 'driver-proof', 'edits-proof',
  'fetch-proof', 'injection-proof', 'mcp-proof', 'mode-reset-proof', 'part-h-proof', 'part-j-proof', 'persona-chip-proof',
  'plan-gate-proof', 'questions-proof', 'resilience-proof', 'sandbox-proof', 'sessions-proof', 'skills-proof',
  'slash-proof', 'store-resolution-proof', 'tool-shapes-proof',
];
/** Every awaited launch in a script: its own launch helpers and the driver's start. */
const LAUNCH_CALL = /await (?:launch|drivenLaunch|spawnElectron|startApp)\(/g;
const launchesAfter = (source: string, seed: string) => {
  const at = source.indexOf(seed);
  expect(at, `${seed} is there`).toBeGreaterThan(0);
  const calls = [...source.matchAll(LAUNCH_CALL)];
  expect(calls.length, 'the script launches').toBeGreaterThan(0);
  for (const call of calls) expect(call.index, `${call[0]} at ${call.index} comes after ${seed}`).toBeGreaterThan(at);
};

describe('the proofs that drive a fresh profile\'s main window answer the first-launch theme question first', () => {
  it.each(DRIVING)('%s imports the answer and writes no preference store of its own', (name) => {
    const source = script(name);
    expect(source).toContain(IMPORT);
    expect(source).toContain('answerThemeQuestion(');
    expect(source).not.toMatch(/writeFileSync\([^)]*preferences\.json/);
  });

  // One profile every launch reopens: answered once at the top level, before the first launch, never in `launch` itself.
  it.each([
    ['artifacts-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
    ['checkpoint-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
    ['code-intel-proof', 'const preferences = join(root, \'preferences\');\nif (!existsSync(join(preferences, \'preferences.json\'))) answerThemeQuestion(preferences);'],
    ['composer-proof', 'for (const dir of [workspaceA, workspaceB, local, preferences]) mkdirSync(dir, { recursive: true });\n// Every launch reads this one store; the first-launch theme question is answered in it once, before the first: its modal\n// would take the composer\'s keys and cover the divider the draft launch presses (`lib/theme-answered.mjs`).\nanswerThemeQuestion(preferences);'],
    ['edits-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
    ['fetch-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
    ['injection-proof', '\nanswerThemeQuestion(profile.preferences);'],
    ['mcp-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
    ['mode-reset-proof', '\nanswerThemeQuestion(preferences);'],
    ['persona-chip-proof', '\nanswerThemeQuestion(preferences);'],
    ['plan-gate-proof', '\nanswerThemeQuestion(join(root, \'preferences\'));'],
    ['questions-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
    ['sessions-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
    ['skills-proof', '\nanswerThemeQuestion(scratch.preferences);'],
    ['slash-proof', '\nanswerThemeQuestion(preferences);'],
    ['store-resolution-proof', '\nanswerThemeQuestion(join(root, \'preferences\'));'],
    ['tool-shapes-proof', 'const preferences = join(root, \'preferences\');\nanswerThemeQuestion(preferences);'],
  ])('%s answers it once in the store every launch reads, before the first', (name, seed) => {
    const source = script(name);
    if (name !== 'edits-proof') launchesAfter(source, seed);
    if (source.includes('async function launch(')) expect(fn(source, 'async function launch(')).not.toContain('answerThemeQuestion(');
    // edits-proof's one launch is a top-level `spawnBounded`, not a helper.
    if (name === 'edits-proof') before(source, seed, 'const result = await spawnBounded(electron');
  });

  it('checkpoint-proof, injection-proof and slash-proof answer it in each further profile before its own launches', () => {
    const checkpoint = script('checkpoint-proof');
    before(checkpoint, '  const hprefs = join(hroot, \'preferences\');\n  answerThemeQuestion(hprefs);', 'await launch(\'hook-capture\', hws, hlocal, hprefs');
    const injection = script('injection-proof');
    before(injection, 'answerThemeQuestion(uprofile.preferences);', 'await launch(\'undecodable\', uprofile');
    const latency = injection.slice(injection.indexOf('const lprofile = '));
    // Once, outside the loop of cold runs that reopen it.
    before(latency, '  answerThemeQuestion(lprofile.preferences);', 'for (let i = 1; i <= latencyRuns; i += 1) {');
    before(latency, 'for (let i = 1; i <= latencyRuns; i += 1) {', 'await launch(name, lprofile, lworkspace');
    const slash = script('slash-proof');
    expect(fn(slash, 'function scratch(')).toContain('answerThemeQuestion(dirs.preferences);');
    for (const profile of ['paletteProfile', 'wiredProfile']) expect(slash).toMatch(new RegExp(`const ${profile} = scratch\\(`));
  });

  // One profile per scenario: its factory answers it, in the store the scenario's launches name.
  it.each([
    ['approvals-proof', 'function profile(', 'answerThemeQuestion(preferences);', 'preferences: where.preferences'],
    ['chat-controls-proof', 'function scenario(', 'answerThemeQuestion(preferences);', 'preferences: s.preferences'],
    ['compression-proof', 'function scenario(', 'answerThemeQuestion(join(root, \'preferences\'));', 'preferences: join(s.root, \'preferences\')'],
    ['continuation-proof', 'function scenario(', 'answerThemeQuestion(preferences);', 'preferences: s.preferences'],
    ['delegation-proof', 'function profile(', 'answerThemeQuestion(preferences);', 'preferences: p.preferences'],
    ['part-j-proof', 'function scenario(', 'answerThemeQuestion(join(root, \'preferences\'));', 'preferences: join(s.root, \'preferences\')'],
    ['resilience-proof', 'function scenario(', 'answerThemeQuestion(join(root, \'preferences\'));', 'preferences: join(s.root, \'preferences\')'],
    ['sandbox-proof', 'function scenario(', 'answerThemeQuestion(join(root, \'preferences\'));', 'preferences: join(s.root, \'preferences\')'],
  ])('%s answers it in each scenario\'s own store, the one its launches name', (name, head, seed, store) => {
    const source = script(name);
    const factory = fn(source, head);
    expect(factory).toContain(seed);
    if (seed === 'answerThemeQuestion(preferences);') {
      before(factory, 'const preferences = join(root, \'preferences\');', seed);
      expect(factory).toMatch(/return \{[^}]*\bpreferences\b/);
    }
    const launch = fn(source, 'async function launch(');
    expect(launch).toContain(store);
    expect(launch).not.toContain('answerThemeQuestion(');
    // A driven launch names `root`'s store (`startApp`): the scenario's own.
    for (const call of source.match(/await startApp\(\{[^}]*\}/g) ?? []) expect(call).toMatch(/root: (?:s\.root|pairRoot)/);
  });

  it('part-j-proof\'s driven pair launch answers it in its own profile', () => {
    const source = script('part-j-proof');
    before(source, 'answerThemeQuestion(join(pairRoot, \'preferences\'));', 'const started = await startApp({\n    root: pairRoot,');
  });

  it('driver-proof launches every profile through the one start that answers it', () => {
    const source = script('driver-proof');
    const launch = fn(source, 'function launch(options)');
    before(launch, 'answerThemeQuestion(join(options.root, \'preferences\'));', 'return startApp(options);');
    expect(source.match(/await startApp\(/g) ?? []).toEqual([]);
    // Four launches, four fresh profiles: none is launched twice.
    const roots = [...source.matchAll(/await launch\(\{\s*root: join\(output, '([\w-]+)'\)/g)].map((m) => m[1]);
    expect(roots).toHaveLength(4);
    expect(new Set(roots).size).toBe(4);
  });

  it('dictation-proof answers it in each scenario\'s profile before its launch', () => {
    const source = script('dictation-proof');
    for (const head of ['async function scenario(', 'async function settingsScenario(']) {
      before(fn(source, head), 'answerThemeQuestion(join(root, \'preferences\'));', 'await startApp({ root, workspace');
    }
    // Each scenario's root is `join(output, name)`: a name used twice would reopen an answered store.
    const names = [...source.matchAll(/await (?:scenario|settingsScenario)\('([\w-]+)'/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(1);
    expect(new Set(names).size).toBe(names.length);
  });

  it('part-h-proof answers it in a store the first time a launch names it, never again on a relaunch', () => {
    const source = script('part-h-proof');
    const launch = fn(source, 'async function launch(');
    before(launch, 'if (!answered.has(preferences)) {\n    answerThemeQuestion(preferences);\n    answered.add(preferences);\n  }', 'await spawnBounded(electron');
    expect(launch).toContain('proofIsolationEnv({ local, preferences })');
    expect(source).toContain('const answered = new Set();');
    expect(source.match(/answerThemeQuestion\(/g)).toHaveLength(1);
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
