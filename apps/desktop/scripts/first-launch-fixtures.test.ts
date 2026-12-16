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
 * Pull request #208's run of the same job (CI 49888303683, the first to plan the run, Tools, Composer and Driver suites)
 * found 28 more behind the same dialog (`docs/defects/twenty-eight-proofs-drive-a-fresh-profile-behind-the-first-launch-theme-dialog-and-never-answer-it.md`).
 * Each answers it now, and every proof that launches the application is held to one rule: it answers the question, or it
 * is listed here with the reason it does not.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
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
    expect(source).not.toContain('appearance/themeChosen');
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

/** The 28 proofs #208's Linux proof job found behind the dialog; each answers it in every profile it launches. */
const ANSWERED_ON_208 = [
  'approvals-proof', 'artifacts-proof', 'chat-controls-proof', 'checkpoint-proof', 'code-intel-proof', 'composer-proof',
  'compression-proof', 'continuation-proof', 'delegation-proof', 'dictation-proof', 'driver-proof', 'edits-proof',
  'fetch-proof', 'injection-proof', 'mcp-proof', 'mode-reset-proof', 'part-h-proof', 'part-j-proof', 'persona-chip-proof',
  'plan-gate-proof', 'questions-proof', 'resilience-proof', 'sandbox-proof', 'sessions-proof', 'skills-proof',
  'slash-proof', 'store-resolution-proof', 'tool-shapes-proof',
];
const OWED = 'owed: launches a fresh profile and does not answer; no CI run has planned it yet, so whether the dialog blocks it is unmeasured (docs/defects/twenty-eight-proofs-drive-a-fresh-profile-behind-the-first-launch-theme-dialog-and-never-answer-it.md)';
/** Every proof that launches the application and does not answer the question, and why. */
const UNANSWERED: Record<string, string> = {
  'onboarding-proof': 'measures the first launch itself, the dialog with it',
  'acp-proof': 'drives the ACP bridges, the driver\'s commands and the approval window, never the main window the dialog covers (green in CI 49888303683)',
  'portable-proof': 'measures a painted window, the launch\'s files and a notice, and never presses or types (green in CI 49888303683)',
  'layout-proof': OWED, 'library-proof': OWED, 'mission-proof': OWED, 'notice-proof': OWED, 'overview-proof': OWED,
  'palette-proof': OWED, 'requirements-proof': OWED, 'retrospective-proof': OWED, 'rows-proof': OWED, 'slice-proof': OWED,
  'terminal-proof': OWED, 'theme-proof': OWED, 'traceability-proof': OWED, 'transcript-proof': OWED, 'update-depth-proof': OWED,
};
/** A launch of the built application, however a script makes it. */
const LAUNCHES = /startApp\(|spawnBounded\(electron|launchOptions\(|proofIsolationEnv\(/;
const answers = (source: string) => source.includes(IMPORT) || source.includes("'appearance/themeChosen'");

describe('every proof that launches the application answers the first-launch theme question, or says why it does not', () => {
  it.each(ANSWERED_ON_208)('%s imports the answer and gives it', (name) => {
    const source = script(name);
    expect(source).toContain(IMPORT);
    expect(source.match(/answerThemeQuestion\(/g)?.length ?? 0, name).toBeGreaterThan(0);
  });

  it('leaves no launching proof unclassified, and no list stale', () => {
    const proofs = readdirSync(SCRIPTS).filter((f) => f.endsWith('-proof.mjs')).map((f) => f.slice(0, -'.mjs'.length)).sort();
    const launching = proofs.filter((name) => LAUNCHES.test(script(name)));
    const answering = launching.filter((name) => answers(script(name)));
    expect(launching.filter((name) => !answering.includes(name) && !(name in UNANSWERED)), 'a launching proof that neither answers nor says why').toEqual([]);
    // A proof listed as not answering does not answer, and launches at all; a repaired one leaves the list.
    for (const name of Object.keys(UNANSWERED)) {
      expect(launching, `${name} launches the application`).toContain(name);
      expect(answering, `${name} is listed as not answering`).not.toContain(name);
    }
    for (const name of ANSWERED_ON_208) expect(answering, name).toContain(name);
  });

  it('answers each profile once: a profile the script launches again is never seeded again', () => {
    // The helper writes `preferences.json` exclusively, so a second answer of one store throws at that launch; the scripts
    // answer where a profile is created. A launch helper that answers would answer every relaunch, so none does.
    for (const name of ANSWERED_ON_208) {
      const source = script(name);
      for (const head of ['async function launch(', 'function launch(', 'const launch = ']) {
        if (!source.includes(head)) continue;
        expect(fn(source, head), `${name}: ${head}`).not.toContain('answerThemeQuestion(');
      }
    }
  });
});
