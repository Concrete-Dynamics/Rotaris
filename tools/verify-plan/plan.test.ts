/**
 * The local verification planner: a diff classifies into the gate, the complete
 * affected proof suites (AGENTS.md's "run the whole suite a part touches"), the
 * architecture documents, and unmapped paths that require explicit review.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLAN_GROUPS } from '../proof-registry/registry.mjs';
import { AREAS, NEVER_AUTOMATIC, RULES, classifyPath, collectGitPaths, diffCitations, formatCitations, formatPlan, isMainModule, manifestReader, matchingRules, narrowTests, parseArgs, pathMatches, planFor, proofsInMap, proofScriptOf, readCitations, resolveCompareRef } from './plan.mjs';
import { REDIRECTING } from '../build-id/build-id.mjs';

const root = join(import.meta.dirname, '..', '..');

const FIXTURE_IDENTITY = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@invalid', '-c', 'commit.gpgsign=false'];
const FIXTURE_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !REDIRECTING.includes(k)));
/** git in a fixture repository, as the planner's own runner answers: trimmed, except a NUL-separated list. */
const fixtureGit = (repo: string) => (args: string[], input?: string): string => {
  const r = spawnSync('git', ['-C', repo, ...FIXTURE_IDENTITY, ...args], { encoding: 'utf8', env: FIXTURE_ENV, ...(input === undefined ? {} : { input }) });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return args.includes('-z') ? r.stdout : r.stdout.trim();
};

const proofsOf = (files: string[]) => planFor(files).proofs;
const reviewOf = (files: string[]) => planFor(files).review.map((r: { path: string }) => r.path);

describe('verification planner — matching', () => {
  it('a directory prefix matches itself and files under it, not a sibling', () => {
    expect(pathMatches('packages/engine/src/run/run.ts', 'packages/engine/src/run/')).toBe(true);
    expect(pathMatches('packages/engine/src/run', 'packages/engine/src/run/')).toBe(true);
    expect(pathMatches('packages/engine/src/runner.ts', 'packages/engine/src/run/')).toBe(false);
  });

  it('a stem matches the file and its test, not a longer sibling name', () => {
    expect(pathMatches('packages/ui/src/composer.ts', 'packages/ui/src/composer')).toBe(true);
    expect(pathMatches('packages/ui/src/composer.test.ts', 'packages/ui/src/composer')).toBe(true);
    expect(pathMatches('packages/ui/src/composer-extra.ts', 'packages/ui/src/composer')).toBe(false);
  });

  it('a trailing-hyphen stem matches the family and nothing else', () => {
    expect(pathMatches('packages/engine/src/session-writer.ts', 'packages/engine/src/session-')).toBe(true);
    expect(pathMatches('packages/engine/src/sessions.ts', 'packages/engine/src/session-')).toBe(false);
  });

  it('longest prefix wins: artifacts are Library, not The run', () => {
    const rules = matchingRules('packages/engine/src/artifacts/store.ts');
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.some((r: { paths: string[] }) => r.paths.includes('packages/engine/src/artifacts/'))).toBe(true);
    expect(classifyPath('packages/engine/src/artifacts/store.ts').areas).toEqual(['library', 'tools']);
  });
});

describe('verification planner — complete suites', () => {
  it('routes the money slider contract and preview to the run, settings, composer and layout suites', () => {
    for (const file of ['packages/contracts/src/money-slider.ts', 'packages/ui/src/MoneySlider.tsx', 'packages/ui/src/money-slider.test.ts']) {
      expect(classifyPath(file).areas).toEqual(['composer', 'configStartup', 'run', 'themeLayout']);
      expect(reviewOf([file])).toEqual([]);
    }
  });

  it('routes the notification bell to the Notices suite, and the proofs\' reading of it to the suites that import it (PD-NOTIFY-002)', () => {
    for (const file of ['packages/ui/src/NotificationBell.tsx', 'packages/ui/src/notification-bell.test.ts']) {
      expect(classifyPath(file).areas).toEqual(['notice']);
      expect(reviewOf([file])).toEqual([]);
    }
    const importers = proofsOf(['apps/desktop/scripts/lib/notice-list.mjs']);
    expect(importers).toEqual(expect.arrayContaining(['notice-proof', 'slash-proof', 'retrospective-proof']));
    expect(reviewOf(['apps/desktop/scripts/lib/notice-list.mjs'])).toEqual([]);
  });

  it('a Settings page takes, beside the settings suites, the suites that press it (PD-CONFIG-012)', () => {
    const areasOf = (files: readonly string[]) => files.map((file) => classifyPath(file).areas);
    const each = (files: readonly string[], areas: readonly string[]) => {
      for (const got of areasOf(files)) expect(got).toEqual(areas);
      for (const file of files) expect(reviewOf([file]), file).toEqual([]);
    };
    each(['packages/ui/src/settings/ConfigSettings.tsx', 'packages/ui/src/settings/Providers.tsx', 'packages/ui/src/settings/Providers.test.ts'],
      ['configStartup', 'themeLayout']);
    each(['packages/ui/src/settings/InstructionsFlow.tsx', 'packages/ui/src/settings/instructions-flow.ts', 'packages/ui/src/settings/Inventories.tsx',
      'packages/ui/src/settings/SkillsSettings.tsx'], ['configStartup', 'notice', 'themeLayout', 'tools']);
    each(['packages/ui/src/settings/ProjectSettings.tsx', 'packages/ui/src/settings/InitGrid.tsx', 'packages/ui/src/settings/project-init.ts'],
      ['configStartup', 'notice']);
    each(['packages/ui/src/settings/PermissionsSettings.tsx', 'packages/ui/src/settings/SecurityPolicy.tsx'],
      ['composer', 'configStartup', 'themeLayout', 'tools']);
    // The suites by name: the layout suite for Models, the skills and injection suites for Instructions, the init and notice
    // suites for Initialization, the sandbox and mode-reset suites for Permissions, and the settings suite for every page.
    expect(proofsOf(['packages/ui/src/settings/Providers.tsx'])).toEqual(expect.arrayContaining(['layout-proof', 'settings-proof']));
    expect(proofsOf(['packages/ui/src/settings/InstructionsFlow.tsx'])).toEqual(expect.arrayContaining(['injection-proof', 'notice-proof', 'settings-proof', 'skills-proof', 'theme-proof']));
    expect(proofsOf(['packages/ui/src/settings/InitGrid.tsx'])).toEqual(expect.arrayContaining(['init-proof', 'notice-proof']));
    expect(proofsOf(['packages/ui/src/settings/PermissionsSettings.tsx'])).toEqual(expect.arrayContaining(['mode-reset-proof', 'sandbox-proof', 'settings-proof']));
    // Every other part of the page still takes the settings suites alone.
    expect(classifyPath('packages/ui/src/settings/ToolsBoard.tsx').areas).toEqual(['configStartup']);
  });

  it('a run-loop file takes the whole The run suite, not only part-h-proof', () => {
    const proofs = proofsOf(['packages/engine/src/run/run.ts']);
    expect(proofs).toEqual([...AREAS.run!.proofs].sort());
    expect(proofs).toContain('part-h-proof');
    expect(proofs).toContain('resilience-proof');
    expect(proofs).toContain('checkpoint-proof');
    expect(proofs).not.toContain('terminal-proof');
  });

  it('an agent-tools file takes the whole Tools suite, not only fetch-proof', () => {
    const proofs = proofsOf(['packages/agent-tools/src/tools/fetch.ts']);
    expect(proofs).toEqual([...AREAS.tools!.proofs].sort());
    expect(proofs).toContain('edits-proof');
    expect(proofs).toContain('mcp-proof');
    expect(proofs).not.toContain('part-h-proof');
  });

  it('the delegation cards take mission-proof and not the terminal suite, and the Overview that draws them takes both proofs (PD-MONITOR-009)', () => {
    expect(proofsOf(['packages/ui/src/DelegationCards.tsx'])).toEqual(['mission-proof']);
    expect(proofsOf(['packages/ui/src/OverviewView.tsx'])).toEqual(['mission-proof', 'overview-proof']);
  });

  it('a transcript file takes transcript, rows and update-depth together', () => {
    expect(proofsOf(['packages/ui/src/transcript/Row.tsx'])).toEqual(
      ['rows-proof', 'transcript-proof', 'update-depth-proof'],
    );
  });

  it('union of two areas keeps both complete suites', () => {
    const proofs = proofsOf([
      'packages/engine/src/run/run.ts',
      'packages/ui/src/DelegationCards.tsx',
    ]);
    expect(proofs).toEqual([...new Set([...AREAS.run!.proofs, 'mission-proof'])].sort());
  });

  it('changing a proof script schedules that proof', () => {
    expect(proofScriptOf('apps/desktop/scripts/part-h-proof.mjs')).toBe('part-h-proof');
    expect(proofsOf(['apps/desktop/scripts/part-h-proof.mjs'])).toEqual(['part-h-proof']);
    expect(proofsOf(['apps/desktop/scripts/terminal-proof/packaged.mjs'])).toEqual(['terminal-proof']);
  });
});

describe('verification planner — review and unknown', () => {
  it('an unmapped path requires explicit review and schedules no suite by omission', () => {
    const plan = planFor(['no-such-area/mystery.ts']);
    expect(plan.unknown).toEqual(['no-such-area/mystery.ts']);
    expect(plan.review.map((r: { path: string }) => r.path)).toEqual(['no-such-area/mystery.ts']);
    expect(plan.proofs).toEqual([]);
    expect(plan.review[0]!.reason).toMatch(/unmapped path/);
  });

  it('contracts commands.ts is a shared seam: classified, still review, no silent suite', () => {
    const plan = planFor(['packages/contracts/src/commands.ts']);
    expect(plan.unknown).toEqual([]);
    expect(reviewOf(['packages/contracts/src/commands.ts'])).toEqual(['packages/contracts/src/commands.ts']);
    expect(plan.views).toContain('docs/architecture/views/04-seams.md');
    expect(plan.proofs).toEqual([]);
  });

  it('run-host dispatch is a shared seam and takes both The run and Tools suites', () => {
    const plan = planFor(['apps/desktop/src/run-host/dispatch.ts']);
    expect(plan.proofs).toEqual([...new Set([...AREAS.run!.proofs, ...AREAS.tools!.proofs])].sort());
    expect(reviewOf(['apps/desktop/src/run-host/dispatch.ts'])).toEqual(['apps/desktop/src/run-host/dispatch.ts']);
  });

  it('docs-only AGENTS.md is known: gate, no proofs, no review', () => {
    const plan = planFor(['AGENTS.md']);
    expect(plan.unknown).toEqual([]);
    expect(plan.proofs).toEqual([]);
    expect(plan.review).toEqual([]);
    expect(plan.gate).toEqual(['pnpm check']);
  });

  it('the AppImage launcher, its check, the renderer-sandbox reading, the generator patch and the installed-package proof owe linux-acceptance-proof, exact files alone', () => {
    for (const file of ['apps/desktop/scripts/lib/appimage-launcher.AppRun', 'apps/desktop/scripts/lib/appimage-launcher.mjs',
      'apps/desktop/scripts/lib/appimage-launcher.test.ts', 'apps/desktop/scripts/lib/renderer-sandbox.mjs',
      'apps/desktop/scripts/lib/renderer-sandbox.test.ts', 'apps/desktop/scripts/lib/installed-package.mjs',
      'apps/desktop/scripts/lib/installed-package.test.ts', 'apps/desktop/scripts/lib/linux-acceptance.mjs',
      'apps/desktop/scripts/lib/linux-acceptance.test.ts', 'apps/desktop/scripts/linux-acceptance-proof.mjs',
      'patches/app-builder-lib@26.18.0.patch']) {
      const plan = planFor([file]);
      expect(plan.proofs, file).toEqual(['linux-acceptance-proof']);
      expect(plan.review, file).toEqual([]);
    }
    expect(reviewOf(['apps/desktop/scripts/lib/appimage-launcher-extra.mjs', 'apps/desktop/scripts/lib/renderer.mjs', 'apps/desktop/scripts/lib/bounded-launch.mjs']))
      .toEqual(['apps/desktop/scripts/lib/appimage-launcher-extra.mjs', 'apps/desktop/scripts/lib/renderer.mjs', 'apps/desktop/scripts/lib/bounded-launch.mjs']);
    expect(planFor(['patches/app-builder-lib@26.18.1.patch', 'patches/other.patch']).unknown).toEqual(['patches/app-builder-lib@26.18.1.patch', 'patches/other.patch']);
  });

  it('the theme answer fixture owes every proof that reads it, not a blanket exemption for shared helpers', () => {
    for (const file of ['apps/desktop/scripts/lib/theme-answered.mjs', 'apps/desktop/scripts/lib/theme-answered.test.ts']) {
      const plan = planFor([file]);
      expect(plan.proofs, file).toEqual(['config-proof', 'exit-trace-proof', 'init-proof', 'settings-proof', 'updater-proof', 'workspace-proof']);
      expect(plan.review, file).toEqual([]);
    }
    expect(reviewOf(['apps/desktop/scripts/lib/theme-answered-extra.mjs'])).toHaveLength(1);
  });

  it('maps the Settings number-field helper to the two suites that import it', () => {
    for (const file of ['apps/desktop/scripts/lib/settings-runtime-field.mjs', 'apps/desktop/scripts/lib/settings-runtime-field.test.ts']) {
      expect(planFor([file]).proofs).toEqual(['continuation-proof', 'retrospective-proof']);
      expect(reviewOf([file])).toEqual([]);
    }
  });

  it('the scenario selector alone requires its consuming suite', () => {
    expect(planFor(['apps/desktop/scripts/lib/scenario-select.mjs']).proofs).toEqual(['git-proof']);
  });

  it('the worktree flow model takes the Git view suite and names its scenario', () => {
    const plan = planFor(['packages/ui/src/git-flow.ts', 'packages/ui/src/git-flow.test.ts']);
    expect(plan.proofs).toEqual(['git-proof']);
    expect(plan.review).toEqual([]);
    expect(plan.notes.join(' ')).toContain('--only=flow');
  });

  it('a name that only begins like the flow model stays review and takes no Git suite; a Windows path reads the same', () => {
    for (const file of ['packages/ui/src/git-flowish.ts', 'packages/ui/src/no-such-surface.tsx']) {
      expect(proofsOf([file]), file).toEqual([]);
      expect(reviewOf([file]), file).toEqual([file]);
    }
    expect(planFor(['packages\\ui\\src\\git-flow.ts']).proofs).toEqual(['git-proof']);
    expect(planFor(['.\\packages\\ui\\src\\git-flow.test.ts']).proofs).toEqual(['git-proof']);
    expect(planFor(['packages/ui/src/git-flow.ts', 'packages/ui/src/git-flowish.ts', 'docs/README.md']).review.map((r: { path: string }) => r.path))
      .toEqual(['packages/ui/src/git-flowish.ts']);
  });

  it('names a manual proof the diff touches instead of scheduling it', () => {
    const plan = planFor(['apps/desktop/scripts/slice-proof.mjs']);
    expect(plan.manual).toEqual(['slice-proof']);
    expect(plan.proofs).not.toContain('slice-proof');
    expect(formatPlan(plan)).toContain('Manual (never automatic');
  });

  it('live-run is never scheduled automatically', () => {
    const plan = planFor(['apps/desktop/scripts/live-run.mjs']);
    expect(plan.proofs).not.toContain('live-run');
    expect(plan.notes.some((n: string) => n.includes('never automatic'))).toBe(true);
  });

  it('slice-proof is never scheduled automatically', () => {
    const plan = planFor(['apps/desktop/scripts/slice-proof.mjs']);
    expect(plan.proofs).not.toContain('slice-proof');
    expect(plan.notes.some((n: string) => n.includes('never automatic'))).toBe(true);
  });

  it('main.tsx is a composition root: classified, still review, no silent suite', () => {
    const plan = planFor(['apps/desktop/src/renderer/main.tsx']);
    expect(plan.unknown).toEqual([]);
    expect(reviewOf(['apps/desktop/src/renderer/main.tsx'])).toEqual(['apps/desktop/src/renderer/main.tsx']);
    expect(plan.proofs).toEqual([]);
    expect(plan.views).toContain('docs/architecture/views/04-seams.md');
  });

  it('shell.ts is a composition root: classified, still review, no silent suite', () => {
    const plan = planFor(['apps/desktop/src/renderer/shell.ts']);
    expect(plan.unknown).toEqual([]);
    expect(reviewOf(['apps/desktop/src/renderer/shell.ts'])).toEqual(['apps/desktop/src/renderer/shell.ts']);
    expect(plan.proofs).toEqual([]);
  });

  it('display-prefs stays Theme and layout after shell was split out', () => {
    expect(proofsOf(['apps/desktop/src/renderer/display-prefs.ts'])).toEqual([...AREAS.themeLayout!.proofs].sort());
    expect(reviewOf(['apps/desktop/src/renderer/display-prefs.ts'])).toEqual([]);
  });

  it('session-view takes transcript and mission (the persona window shares it)', () => {
    expect(proofsOf(['apps/desktop/src/renderer/session-view.ts'])).toEqual(
      [...new Set([...AREAS.transcript!.proofs, ...AREAS.mission!.proofs])].sort(),
    );
  });

  it('a generated kernel file is skipped, not unknown', () => {
    const plan = planFor(['packages/kernel/src/generated/requirements.ts']);
    expect(plan.unknown).toEqual([]);
    expect(plan.proofs).toEqual([]);
    expect(plan.review).toEqual([]);
    expect(plan.notes).toEqual(['skipped']);
  });

  it('a CONTEXT.md glossary file is known: no proofs, no review', () => {
    const plan = planFor(['packages/engine/CONTEXT.md']);
    expect(plan.unknown).toEqual([]);
    expect(plan.proofs).toEqual([]);
    expect(plan.review).toEqual([]);
  });
});

describe('verification planner — documentation, and the verification path itself', () => {
  it('the root README.md and SECURITY.md are documentation: known, no proofs, no review', () => {
    const plan = planFor(['README.md', 'SECURITY.md']);
    expect(plan.unknown).toEqual([]);
    expect(plan.proofs).toEqual([]);
    expect(plan.review).toEqual([]);
    // A file only named like one stays unmapped.
    expect(planFor(['README.mdx']).unknown).toEqual(['README.mdx']);
  });

  it.each([
    'tools/verify-plan/plan.mjs',
    'tools/verify-plan/map.mjs',
    'tools/verify-plan/manifest-guard.mjs',
    'tools/proof-run/run.mjs',
    'tools/proof-run/ci.mjs',
    'tools/proof-registry/registry.mjs',
    '.github/workflows/ci.yml',
  ])('%s takes the whole git-proof, its end-to-end smoke, and asks for no review', (file) => {
    const plan = planFor([file]);
    expect(plan.proofs).toEqual(['git-proof']);
    expect(plan.areas).toEqual(['tooling']);
    expect(plan.review).toEqual([]);
    expect(plan.unknown).toEqual([]);
  });

  it('the tooling suite is the registry\'s, and no other workflow or tool takes it', () => {
    expect(AREAS.tooling?.proofs).toEqual(PLAN_GROUPS.tooling);
    expect(proofsOf(['.github/workflows/release.yml'])).toEqual([]);
    expect(proofsOf(['tools/dev-time/cli.mjs'])).toEqual([]);
  });
});

describe('verification planner — the workspace manifests pass the guard or stay review', () => {
  const pkg = (scripts: Record<string, string>, extra: Record<string, unknown> = {}): string =>
    `${JSON.stringify({ name: 'fixture', private: true, scripts, ...extra }, null, 2)}\n`;
  const base = { lint: 'node tools/check-a.mjs && node tools/check-b.mjs', build: 'pnpm --filter @rotaris/desktop build' };
  const split = { ...base, lint: 'node tools/dev-time/cli.mjs parallel lint:a', 'lint:a': 'node tools/check-a.mjs', spec: 'node tools/spec.mjs' };

  it('without both sides of the diff (--files) the manifests stay review', () => {
    expect(reviewOf(['package.json', 'pnpm-workspace.yaml'])).toEqual(['package.json', 'pnpm-workspace.yaml']);
  });

  it('a reviewed change takes the tooling suite and names why; any other stays review and says why the guard refused', () => {
    const cleared = classifyPath('package.json', { manifest: { before: pkg(base), after: pkg(split) } });
    expect(cleared).toMatchObject({ areas: ['tooling'], proofs: ['git-proof'], review: null, unknown: false });
    expect(cleared.notes.join(' ')).toMatch(/development scripts alone/);
    const pinned = classifyPath('package.json', { manifest: { before: pkg(base), after: pkg(split, { devDependencies: { vitest: '9' } }) } });
    expect(pinned.proofs).toEqual([]);
    expect(pinned.review).toMatch(/workspace scripts or pins.*devDependencies/);
  });

  it('the reviewed generator patch takes linux-acceptance-proof beside the tooling suite; another patch stays review', () => {
    const ws = (extra: string) => `packages:\n  - packages/*\ntrustPolicy: no-downgrade\n${extra}\n`;
    const patched = classifyPath('pnpm-workspace.yaml', { manifest: { before: ws(''), after: ws('patchedDependencies:\n  app-builder-lib@26.18.0: patches/app-builder-lib@26.18.0.patch') } });
    expect(patched).toMatchObject({ areas: ['tooling'], review: null, unknown: false });
    expect([...patched.proofs].sort()).toEqual(['git-proof', 'linux-acceptance-proof']);
    const other = classifyPath('pnpm-workspace.yaml', { manifest: { before: ws(''), after: ws('patchedDependencies:\n  app-builder-lib@26.18.0: patches/x.patch') } });
    expect(other.proofs).toEqual([]);
    expect(other.review).toMatch(/workspace scripts or pins.*dependency patch nobody reviewed/);
  });

  it('clears only the exact ESLint resolver change, retaining the tooling suite and component view', () => {
    const path = 'eslint.config.js';
    const before = 'fc294fcee231e49b06fb87f3f7f145c64f009728';
    const after = 'a316c8717cedb9f4f0f47af91041dbe4865e4943';
    const plan = (from: string, to: string, modes = '100644 100644') => planFor([path], {
      manifests: manifestReader(root, 'base', (args) => {
        if (args[0] === 'diff') return `:${modes} ${from} ${'0'.repeat(40)} M\t${path}`;
        if (args[0] === 'hash-object') return to;
        throw new Error(args.join(' '));
      }),
    });
    expect(plan(before, after)).toMatchObject({ proofs: ['git-proof'], review: [], views: ['docs/architecture/views/01-component-view.md'] });
    const acpBase = '2c379ff35747380105588c6189174278c9ccc127';
    const acpAfter = '71693718a373ac6030e980336f1189bb91bb5d9c';
    expect(plan(acpBase, acpAfter)).toMatchObject({ proofs: ['git-proof'], review: [] });
    for (const rejected of [planFor([path]), plan(before, acpAfter), plan(acpBase, after), plan(after, before),
      plan(before, 'f'.repeat(40)), plan(before, after, '100644 100755'), plan(before, after, '120000 100644')]) {
      expect(rejected.review).toMatchObject([{ path }]);
    }
  });

  it('planFor reads each guarded path through the manifests it is handed, and no other path', () => {
    const asked: string[] = [];
    const plan = planFor(['package.json', 'docs/README.md'], {
      manifests: (path: string) => { asked.push(path); return { before: pkg(base), after: pkg(split) }; },
    });
    expect(asked).toEqual(['package.json']);
    expect(plan.proofs).toEqual(['git-proof']);
    expect(plan.review).toEqual([]);
  });

  it('over a real repository both sides are read from git and the tree: the reviewed shapes clear, the rest refuse', () => {
    const repo = mkdtempSync(join(tmpdir(), 'rotaris-verify-plan-manifests-'));
    const git = fixtureGit(repo);
    const yaml = (sqlite: boolean, age = 10080) => `packages:\n  - packages/*\nallowBuilds:\n  better-sqlite3: ${sqlite}\n  electron: true\nminimumReleaseAge: ${age}\n`;
    const plan = () => {
      const collected = collectGitPaths(repo, 'base', { git });
      return planFor(collected.files, { manifests: manifestReader(repo, collected.base, git) });
    };
    try {
      git(['init', '-q', '-b', 'main']);
      writeFileSync(join(repo, 'package.json'), pkg(base));
      writeFileSync(join(repo, 'pnpm-workspace.yaml'), yaml(true));
      git(['add', '-A']);
      git(['commit', '-q', '-m', 'base']);
      git(['branch', 'base']);
      writeFileSync(join(repo, 'package.json'), pkg(split));
      writeFileSync(join(repo, 'pnpm-workspace.yaml'), yaml(false));
      git(['commit', '-q', '-am', 'scripts and the install policy']);
      expect(plan()).toMatchObject({ proofs: ['git-proof'], review: [], unknown: [], manual: [] });
      // The working tree is what is planned: an uncommitted pin beside the policy is refused.
      writeFileSync(join(repo, 'pnpm-workspace.yaml'), yaml(false, 0));
      expect(plan().review).toEqual([{ path: 'pnpm-workspace.yaml', reason: expect.stringContaining('minimumReleaseAge') }]);
      // A manifest the base does not hold is added, and never cleared.
      git(['checkout', '-q', '--', 'pnpm-workspace.yaml']);
      git(['rm', '-q', '--cached', 'package.json']);
      git(['commit', '-q', '-m', 'untrack']);
      git(['branch', '-f', 'base']);
      git(['add', 'package.json']);
      expect(plan().review).toEqual([{ path: 'package.json', reason: expect.stringContaining('added') }]);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe('verification planner — architecture and tests', () => {
  it('a run-loop change names the runtime and state-ownership views', () => {
    const plan = planFor(['packages/engine/src/run/run.ts']);
    expect(plan.views).toEqual([
      'docs/architecture/views/03-runtime-view.md',
      'docs/architecture/views/05-state-ownership.md',
    ]);
  });

  it('narrow tests list a changed test file and a sibling the exists hook confirms', () => {
    expect(narrowTests(['packages/engine/src/run/run.test.ts'])).toEqual(['packages/engine/src/run/run.test.ts']);
    expect(narrowTests(['packages/engine/src/run/run.ts'], (p: string) => p === 'packages/engine/src/run/run.test.ts'))
      .toEqual(['packages/engine/src/run/run.test.ts']);
    expect(narrowTests(['packages/engine/src/run/run.ts'], () => false)).toEqual([]);
  });

  it('the printed plan names the gate, the complete suites and review', () => {
    const text = formatPlan(planFor(['packages/engine/src/run/run.ts', 'no-such-area/mystery.ts']));
    expect(text).toMatch(/REVIEW REQUIRED/);
    expect(text).toMatch(/pnpm check/);
    expect(text).toContain('the pull request\'s gate runs it again remotely');
    expect(text).toContain('the pull request\'s proofs job runs these complete suites on its Linux runner');
    expect(text).toContain('locally only to diagnose');
    expect(text).toMatch(/complete suites: The run/);
    expect(text).toMatch(/pnpm part-h-proof/);
    expect(text).toMatch(/docs\/architecture\/views\/03-runtime-view\.md/);
    expect(text).toMatch(/unmapped path/);
  });

  it('an empty plan prints nothing to verify', () => {
    const text = formatPlan(planFor([]));
    expect(text).toMatch(/nothing to verify/);
    expect(planFor([]).gate).toEqual([]);
  });
});

describe('verification planner — argv and git', () => {
  it('parseArgs keeps flags after --files as flags, not paths', () => {
    const parsed = parseArgs(['--files', 'AGENTS.md', 'packages/engine/src/run/run.ts', '--json', '--strict']);
    expect(parsed.files).toEqual(['AGENTS.md', 'packages/engine/src/run/run.ts']);
    expect(parsed.json).toBe(true);
    expect(parsed.strict).toBe(true);
    expect(parsed.drift).toBe(false);
    expect(parsed.unknown).toEqual([]);
    expect(parseArgs(['--drift']).drift).toBe(true);
  });

  it('parseArgs accepts --base= and --base <ref>, and flags before --files', () => {
    expect(parseArgs(['--base=origin/main', '--files', 'AGENTS.md']).base).toBe('origin/main');
    expect(parseArgs(['--json', '--files', 'AGENTS.md', '--base', 'HEAD']).base).toBe('HEAD');
    expect(parseArgs(['--base']).unknown).toEqual(['--base (missing value)']);
  });

  it('resolveCompareRef falls back to origin/<name> when the local ref is missing', () => {
    const git = (args: string[]) => {
      if (args.join(' ') === 'rev-parse --verify main') throw new Error('missing');
      if (args.join(' ') === 'rev-parse --verify origin/main') return 'abc';
      throw new Error(`unexpected git ${args.join(' ')}`);
    };
    expect(resolveCompareRef('main', git)).toBe('origin/main');
  });

  it('resolveCompareRef passes over a local ref its origin copy already contains, and keeps one with commits of its own', () => {
    const repo = mkdtempSync(join(tmpdir(), 'rotaris-verify-plan-stale-'));
    const git = fixtureGit(repo);
    try {
      git(['init', '-q', '--initial-branch=main']);
      git(['commit', '-q', '--allow-empty', '-m', 'old']);
      expect(resolveCompareRef('main', git)).toBe('main');
      git(['switch', '-q', '-c', 'topic']);
      git(['commit', '-q', '--allow-empty', '-m', 'landed since']);
      git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      expect(resolveCompareRef('main', git)).toBe('origin/main');
      git(['switch', '-q', 'main']);
      git(['commit', '-q', '--allow-empty', '-m', 'only here']);
      expect(resolveCompareRef('main', git)).toBe('main');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('resolveCompareRef does not invent origin/ for a non-simple ref', () => {
    const git = (args: string[]) => {
      throw new Error(`missing ${args.join(' ')}`);
    };
    expect(() => resolveCompareRef('origin/main', git)).toThrow(/tried origin\/main\)$/);
  });

  it('collectGitPaths uses origin/main and throws on a git failure, never an empty plan', () => {
    const git = (args: string[]) => {
      const cmd = args.join(' ');
      if (cmd === 'rev-parse --verify main') throw new Error('missing');
      if (cmd === 'rev-parse --verify origin/main') return 'aaa';
      if (cmd === 'merge-base HEAD origin/main') return 'deadbeef';
      if (cmd === 'diff --name-only --no-renames -z deadbeef') return 'packages/engine/src/run/run.ts\0';
      if (cmd.startsWith('diff --name-only --no-renames -z')) return '';
      if (cmd === 'ls-files --others --exclude-standard -z') return '';
      throw new Error(`unexpected git ${cmd}`);
    };
    const { base, files } = collectGitPaths('/repo', 'main', { git });
    expect(base).toBe('deadbeef');
    expect(files).toEqual(['packages/engine/src/run/run.ts']);
  });

  it('collectGitPaths names both sides of a rename and a deletion, over a real repository', () => {
    const repo = mkdtempSync(join(tmpdir(), 'rotaris-verify-plan-rename-'));
    const git = fixtureGit(repo);
    try {
      git(['init', '-q']);
      mkdirSync(join(repo, 'packages', 'ui', 'src'), { recursive: true });
      writeFileSync(join(repo, 'packages', 'ui', 'src', 'git-flow.ts'), 'export const flow = 1;\n');
      writeFileSync(join(repo, 'packages', 'ui', 'src', 'gone.ts'), 'export const gone = 1;\n');
      git(['add', '-A']);
      git(['commit', '-q', '-m', 'base']);
      git(['branch', 'base']);
      git(['mv', 'packages/ui/src/git-flow.ts', 'packages/ui/src/renamed-flow.ts']);
      git(['rm', '-q', 'packages/ui/src/gone.ts']);
      git(['commit', '-q', '-m', 'rename and delete']);
      const { files } = collectGitPaths(repo, 'base', { git });
      // Without both sides a rename out of the Git suite's stem would plan no git-proof at all.
      expect(files).toEqual(['packages/ui/src/git-flow.ts', 'packages/ui/src/gone.ts', 'packages/ui/src/renamed-flow.ts']);
      expect(planFor(files).proofs).toContain('git-proof');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('collectGitPaths names a type change — git-flow.ts become a symlink — which --diff-filter=ACMRD never listed', () => {
    const repo = mkdtempSync(join(tmpdir(), 'rotaris-verify-plan-typechange-'));
    const git = fixtureGit(repo);
    try {
      git(['init', '-q']);
      mkdirSync(join(repo, 'packages', 'ui', 'src'), { recursive: true });
      writeFileSync(join(repo, 'packages', 'ui', 'src', 'git-flow.ts'), 'export const flow = 1;\n');
      git(['add', '-A']);
      git(['commit', '-q', '-m', 'base']);
      git(['branch', 'base']);
      // The type change is made in the index (mode 120000), so no host needs the right to create a symlink.
      const blob = git(['hash-object', '-w', '--stdin'], 'elsewhere.ts').trim();
      git(['update-index', '--cacheinfo', `120000,${blob},packages/ui/src/git-flow.ts`]);
      git(['commit', '-q', '-m', 'type change']);
      git(['checkout', 'HEAD', '--', 'packages/ui/src/git-flow.ts']);
      // The counterexample: the filter the planner used until 2026-12-15 lists nothing here.
      expect(git(['diff', '--name-only', '--no-renames', '--diff-filter=ACMRD', 'base', 'HEAD']).trim()).toBe('');
      expect(git(['diff', '--name-status', '--no-renames', 'base', 'HEAD']).trim()).toBe('T\tpackages/ui/src/git-flow.ts');
      const { files } = collectGitPaths(repo, 'base', { git });
      expect(files).toEqual(['packages/ui/src/git-flow.ts']);
      expect(planFor(files).proofs).toEqual(['git-proof']);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('collectGitPaths reads NUL-separated names whole: a space or a line break is part of the name', () => {
    const git = (args: string[]) => {
      const cmd = args.join(' ');
      if (cmd === 'rev-parse --verify main') return 'aaa';
      if (cmd === 'merge-base HEAD main') return 'deadbeef';
      if (cmd === 'diff --name-only --no-renames -z deadbeef') return ' docs/a b.md\0docs/c\nd.md\0';
      if (cmd.startsWith('diff --name-only --no-renames -z') || cmd === 'ls-files --others --exclude-standard -z') return '';
      throw new Error(`unexpected git ${cmd}`);
    };
    expect(collectGitPaths('/repo', 'main', { git }).files).toEqual([' docs/a b.md', 'docs/c\nd.md']);
  });

  it('collectGitPaths throws when merge-base fails', () => {
    const git = (args: string[]) => {
      if (args[0] === 'rev-parse') return 'aaa';
      throw new Error('merge-base failed');
    };
    expect(() => collectGitPaths('/repo', 'main', { git })).toThrow(/merge-base failed/);
  });

  it('isMainModule resolves a relative argv path against cwd', () => {
    const script = resolve(root, 'tools/verify-plan/plan.mjs');
    expect(isMainModule(script, pathToFileURL(script).href)).toBe(true);
    expect(isMainModule(join('tools', 'verify-plan', 'plan.mjs'), pathToFileURL(script).href)).toBe(true);
    expect(isMainModule(undefined, pathToFileURL(script).href)).toBe(false);
  });

  it('CLI --files then --json does not classify --json as a path', () => {
    const script = join(root, 'tools', 'verify-plan', 'plan.mjs');
    const out = execFileSync(process.execPath, [script, '--files', 'AGENTS.md', '--json'], {
      encoding: 'utf8',
      cwd: root,
    });
    const plan = JSON.parse(out) as { paths: Array<{ path: string }>; unknown: string[]; citations: { unread?: string } };
    expect(plan.paths.map((p) => p.path)).toEqual(['AGENTS.md']);
    expect(plan.unknown).toEqual([]);
    // --files reads no git, so there is no merge-base to read the citations against: said, never an empty list.
    expect(plan.citations.unread).toMatch(/no merge-base/);
  });

  it('CLI unknown argument and --strict unmapped path exit 2', () => {
    const script = join(root, 'tools', 'verify-plan', 'plan.mjs');
    const run = (args: string[]) => {
      try {
        execFileSync(process.execPath, [script, ...args], {
          encoding: 'utf8',
          cwd: root,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        throw new Error('expected exit 2');
      } catch (err) {
        return err as { status?: number; stderr?: string };
      }
    };
    const unknown = run(['--nope']);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toMatch(/unknown argument/);
    const strict = run(['--files', 'no-such-area/mystery.ts', '--strict']);
    expect(strict.status).toBe(2);
  });
});

describe('verification planner — the map stays honest', () => {
  it('every area id a rule names exists', () => {
    for (const rule of RULES) {
      for (const id of rule.areas ?? []) {
        expect(AREAS[id], `unknown area ${id}`).toBeTruthy();
      }
    }
  });

  it('every proof the map names is a package.json script, and every *-proof script is in the map', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const scripts = new Set(Object.keys(pkg.scripts));
    const mapped = proofsInMap();
    for (const proof of mapped) {
      expect(scripts.has(proof), `${proof} is not a package.json script`).toBe(true);
    }
    const proofScripts = [...scripts].filter((s) => /^(?:[a-z0-9-]+)-proof$/.test(s));
    const missing = proofScripts.filter((s) => !mapped.has(s) && !NEVER_AUTOMATIC.includes(s));
    expect(missing, `proof scripts not in the map: ${missing.join(', ')}`).toEqual([]);
    for (const name of NEVER_AUTOMATIC) {
      expect(scripts.has(name) || name === 'live-run', `${name} should remain a known never-automatic script`).toBe(true);
    }
  });

  it('every rule path names at least one tracked file', () => {
    const listed = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
      .split('\0')
      .filter(Boolean);
    const missing: string[] = [];
    for (const rule of RULES) {
      for (const pat of rule.paths) {
        if (!listed.some((f) => pathMatches(f, pat))) missing.push(pat);
      }
    }
    expect(missing, `rule paths that match nothing: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('verification planner — the requirements this diff cites (R-092, hardening H2)', () => {
  // Made-up identifiers, assembled at run time so that no citation of an undefined one is written here
  // (`rotaris/requirement-citations-resolve`); the section reads what `pnpm req-coverage --since` returns.
  const fake = (domain: string, n: string): string => ['REQ', domain, n].join('-');
  const [D1, D2, D3, D4] = ['001', '002', '003', '004'].map((n) => fake('DEMO', n)) as [string, string, string, string];
  const OTHER = fake('OTHER', '009');
  const branch = {
    ref: 'origin/main',
    base: '0123456789abcdef0123456789abcdef01234567',
    files: ['packages/a/src/x.ts', 'packages/a/src/x.test.ts'],
    citing: [D1, D3],
    cites: [{ id: D3, files: ['packages/a/src/x.test.ts', 'packages/a/src/x.ts'] }],
    drops: [
      { id: D2, files: ['packages/a/src/x.ts'], citedElsewhere: true },
      { id: D4, files: ['packages/a/src/x.ts'], citedElsewhere: false },
    ],
  };
  const drifted = (id: string) => ({
    id, spec: 'docs/spec/d.md:3',
    definition: { commit: 'c'.repeat(40), date: '2026-02-01' },
    latest: { file: 'packages/a/src/x.ts', commit: 'b'.repeat(40), date: '2026-01-01' },
  });

  it('names what the diff newly cites and drops, and whether a drop is cited elsewhere', () => {
    const c = diffCitations(branch);
    expect(c).toMatchObject({ ref: 'origin/main', files: 2, cited: branch.cites, dropped: branch.drops, drifted: null });
    const text = formatCitations(c).join('\n');
    expect(text).toMatch(/^Requirements this diff cites\n/);
    expect(text).toContain('2 touched files read for citations');
    expect(text).toContain('against origin/main (merge-base 0123456789)');
    expect(text).toContain(`newly cited\n    ${D3}  packages/a/src/x.test.ts, packages/a/src/x.ts`);
    expect(text).toContain(`${D2}  packages/a/src/x.ts  (still cited elsewhere)`);
    expect(text).toContain(`${D4}  packages/a/src/x.ts  (now cited nowhere)`);
    expect(text).toContain('drifted: not read (--drift reads it)');
    expect(text).toContain('a citation is a claim; the test or proof beside it is the evidence');
  });

  it('with --drift, names the drifted among everything the touched files cite, and no other', () => {
    const c = diffCitations(branch, { drifted: [drifted(D1), drifted(OTHER)] });
    expect(c.drifted!.map((d: { id: string }) => d.id)).toEqual([D1]);
    expect(formatCitations(c).join('\n')).toContain(`${D1}  defined 2026-02-01 docs/spec/d.md:3; latest citing 2026-01-01 packages/a/src/x.ts`);
    expect(formatCitations(diffCitations(branch, { drifted: [] })).join('\n')).toContain('drifted: nothing');
  });

  it('says nothing was cited or dropped rather than printing an empty heading', () => {
    const text = formatCitations(diffCitations({ ...branch, files: [], citing: [], cites: [], drops: [] })).join('\n');
    expect(text).toContain('0 touched files');
    expect(text).toContain('newly cited: nothing');
    expect(text).toContain('dropped: nothing');
  });

  it('the printed plan carries the section after the architecture, and only when it was read', () => {
    const plan = planFor(['packages/engine/src/run/run.ts']);
    const text = formatPlan(plan, { citations: diffCitations(branch) });
    expect(text.indexOf('Requirements this diff cites')).toBeGreaterThan(text.indexOf('Architecture'));
    expect(formatPlan(plan)).not.toContain('Requirements this diff cites');
    expect(formatPlan(plan, { citations: { unread: 'git said no' } })).toContain('Requirements this diff cites\n  (not read: git said no)');
  });

  it('a failure to read the citations is the section\'s, never the plan\'s', async () => {
    const c = await readCitations(root, 'refs/no-such-ref-for-verify-plan');
    expect(c).toHaveProperty('unread');
    expect((c as { unread: string }).unread.length).toBeGreaterThan(0);
  });

  describe('over a fixture repository', () => {
    const IDENTITY = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@invalid', '-c', 'commit.gpgsign=false'];
    const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !REDIRECTING.includes(k)));
    let repo = '';
    const git = (args: string[]): string => {
      const r = spawnSync('git', ['-C', repo, ...IDENTITY, ...args], { encoding: 'utf8', env: ENV });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const put = (rel: string, text: string) => { mkdirSync(dirname(join(repo, rel)), { recursive: true }); writeFileSync(join(repo, rel), text); };

    beforeAll(() => {
      repo = mkdtempSync(join(tmpdir(), 'rotaris-verify-plan-'));
      git(['init', '-q']);
      put('packages/a/src/x.ts', `// ${D1}, ${D2}\n`);
      put('packages/a/src/y.ts', `// ${D2}\n`);
      git(['add', '-A']);
      git(['commit', '-q', '-m', 'base']);
      git(['branch', 'base']);
      // The diff: x.ts drops D2 (y.ts still cites it) and cites D3, uncommitted; a new, untracked test cites D4.
      put('packages/a/src/x.ts', `// ${D1}, ${D3}\n`);
      put('packages/a/src/x.test.ts', `// ${D4}\n`);
    });
    afterAll(() => { rmSync(repo, { recursive: true, force: true }); });

    it('reads the section through req-coverage\'s branch report, uncommitted and untracked files included', async () => {
      const c = await readCitations(repo, 'base');
      expect(c).toMatchObject({
        ref: 'base',
        files: 2,
        cited: [{ id: D3, files: ['packages/a/src/x.ts'] }, { id: D4, files: ['packages/a/src/x.test.ts'] }],
        dropped: [{ id: D2, files: ['packages/a/src/x.ts'], citedElsewhere: true }],
        drifted: null,
      });
    });
  });
});

it('plans the composer suite for the running and paused action tests', () => {
  expect(classifyPath('packages/ui/src/continue-action.test.ts').areas).toEqual(['composer']);
});
