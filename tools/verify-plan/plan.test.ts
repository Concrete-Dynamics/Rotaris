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
import { AREAS, NEVER_AUTOMATIC, RULES, SMOKE_PROOF, classifyPath, collectGitPaths, diffCitations, formatCitations, formatPlan, isMainModule, matchingRules, narrowTests, parseArgs, pathMatches, planFor, proofsInMap, proofScriptOf, readCitations, resolveCompareRef } from './plan.mjs';
import { REDIRECTING } from '../build-id/build-id.mjs';
import { PROOFS } from '../proof-registry/registry.mjs';

const root = join(import.meta.dirname, '..', '..');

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

  it('the root README.md and SECURITY.md are documentation: known, no proofs, no review', () => {
    const plan = planFor(['README.md', 'SECURITY.md']);
    expect(plan.unknown).toEqual([]);
    expect(plan.proofs).toEqual([]);
    expect(plan.review).toEqual([]);
    // A file only named like one stays unmapped.
    expect(planFor(['README.mdx']).unknown).toEqual(['README.mdx']);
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

describe('verification planner — the Git view\'s flow takes the Git suite (P05)', () => {
  it('git-flow.ts and its test take git-proof and the Git view, and ask for no review', () => {
    for (const file of ['packages/ui/src/git-flow.ts', 'packages/ui/src/git-flow.test.ts']) {
      const plan = planFor([file]);
      expect(plan.proofs, file).toEqual(['git-proof']);
      expect(plan.areas, file).toEqual(['git']);
      expect(plan.views, file).toEqual([...AREAS.git!.views]);
      expect(plan.review, file).toEqual([]);
      expect(plan.unknown, file).toEqual([]);
    }
  });

  it('a name that only begins like it, and a ui file no rule names, stay review and take no Git suite', () => {
    for (const file of ['packages/ui/src/git-flowish.ts', 'packages/ui/src/no-such-surface.tsx']) {
      const plan = planFor([file]);
      expect(plan.proofs, file).toEqual([]);
      expect(plan.areas, file).not.toContain('git');
      expect(reviewOf([file]), file).toEqual([file]);
    }
  });

  it('beside shell.css it keeps the Theme and layout suite too', () => {
    expect(proofsOf(['packages/ui/src/git-flow.ts', 'packages/ui/src/shell.css'])).toEqual(['git-proof', 'layout-proof', 'theme-proof']);
  });

  it('several paths: each keeps its own reading, the review names only the path that asks for one', () => {
    const plan = planFor(['packages/ui/src/git-flow.ts', 'packages/ui/src/git-flowish.ts', 'docs/README.md']);
    expect(plan.proofs).toEqual(['git-proof']);
    expect(plan.review.map((r: { path: string }) => r.path)).toEqual(['packages/ui/src/git-flowish.ts']);
  });

  it('reads a Windows path as the same path', () => {
    expect(planFor(['packages\\ui\\src\\git-flow.ts']).proofs).toEqual(['git-proof']);
    expect(planFor(['.\\packages\\ui\\src\\git-flow.test.ts']).proofs).toEqual(['git-proof']);
    expect(planFor(['packages\\ui\\src\\git-flowish.ts']).review).toHaveLength(1);
  });

  it('rules of equal match length are a union; a longer match replaces a shorter one', () => {
    const rules = [
      { paths: ['pkg/a/'], proofs: ['one'] },
      { paths: ['pkg/a/'], proofs: ['two'] },
      { paths: ['pkg/'], proofs: ['three'] },
    ];
    expect(matchingRules('pkg/a/x.ts', rules).flatMap((r: { proofs?: string[] }) => r.proofs ?? [])).toEqual(['one', 'two']);
    expect(matchingRules('pkg/b.ts', rules).flatMap((r: { proofs?: string[] }) => r.proofs ?? [])).toEqual(['three']);
  });

  it('the CLI the plan of 2026-12-15 measured (exit 2, review, no git-proof) now exits 0 naming git-proof', () => {
    const script = join(root, 'tools', 'verify-plan', 'plan.mjs');
    const r = spawnSync(process.execPath, [script, '--files', 'packages/ui/src/git-flow.ts', '--strict', '--json'], { cwd: root, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const plan = JSON.parse(r.stdout) as { proofs: string[]; review: unknown[] };
    expect(plan.proofs).toEqual(['git-proof']);
    expect(plan.review).toEqual([]);
  });
});

describe('verification planner — the planner, the proof runner and CI smoke through git-proof', () => {
  it.each([
    'tools/verify-plan/plan.mjs',
    'tools/verify-plan/map.mjs',
    'tools/proof-run/run.mjs',
    'tools/proof-run/ci.mjs',
    'tools/proof-registry/registry.mjs',
    '.github/workflows/ci.yml',
  ])('%s takes git-proof, its end-to-end smoke, and asks for no review', (file) => {
    const plan = planFor([file]);
    expect(plan.proofs).toEqual([SMOKE_PROOF]);
    expect(plan.review).toEqual([]);
    expect(plan.unknown).toEqual([]);
  });

  it('another workflow and the rest of tools/ take no proof', () => {
    expect(proofsOf(['.github/workflows/release.yml'])).toEqual([]);
    expect(proofsOf(['tools/dev-time/cli.mjs'])).toEqual([]);
  });

  it('the smoke is a registry record CI\'s Linux proof job can run unattended: linux, nothing required, never automatic it is not', () => {
    const record = PROOFS.find((p: { id: string }) => p.id === SMOKE_PROOF);
    expect(record).toBeDefined();
    expect(record!.platforms).toContain('linux');
    expect(record!.requires).toEqual([]);
    expect(NEVER_AUTOMATIC).not.toContain(SMOKE_PROOF);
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
    expect(text).toContain('remote pull request checks');
    expect(text).toContain('local commands for diagnosis only');
    expect(text).not.toContain('before each commit');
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
    const IDENTITY = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@invalid', '-c', 'commit.gpgsign=false'];
    const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !REDIRECTING.includes(k)));
    const repo = mkdtempSync(join(tmpdir(), 'rotaris-verify-plan-rename-'));
    const git = (...args: string[]): string => {
      const r = spawnSync('git', ['-C', repo, ...IDENTITY, ...args], { encoding: 'utf8', env: ENV });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    try {
      git('init', '-q');
      mkdirSync(join(repo, 'packages', 'ui', 'src'), { recursive: true });
      writeFileSync(join(repo, 'packages', 'ui', 'src', 'git-flow.ts'), 'export const flow = 1;\n');
      writeFileSync(join(repo, 'packages', 'ui', 'src', 'gone.ts'), 'export const gone = 1;\n');
      git('add', '-A');
      git('commit', '-q', '-m', 'base');
      git('branch', 'base');
      git('mv', 'packages/ui/src/git-flow.ts', 'packages/ui/src/renamed-flow.ts');
      git('rm', '-q', 'packages/ui/src/gone.ts');
      git('commit', '-q', '-m', 'rename and delete');
      const { files } = collectGitPaths(repo, 'base', { git: (args: string[]) => git(...args) });
      // Without both sides a rename out of the Git suite's stem would plan no git-proof at all.
      expect(files).toEqual(['packages/ui/src/git-flow.ts', 'packages/ui/src/gone.ts', 'packages/ui/src/renamed-flow.ts']);
      expect(planFor(files).proofs).toContain('git-proof');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('collectGitPaths names a type change — git-flow.ts become a symlink — which --diff-filter=ACMRD never listed', () => {
    const IDENTITY = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@invalid', '-c', 'commit.gpgsign=false'];
    const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !REDIRECTING.includes(k)));
    const repo = mkdtempSync(join(tmpdir(), 'rotaris-verify-plan-typechange-'));
    const run = (args: string[], input?: string): string => {
      const r = spawnSync('git', ['-C', repo, ...IDENTITY, ...args], { encoding: 'utf8', env: ENV, ...(input === undefined ? {} : { input }) });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    try {
      run(['init', '-q']);
      mkdirSync(join(repo, 'packages', 'ui', 'src'), { recursive: true });
      writeFileSync(join(repo, 'packages', 'ui', 'src', 'git-flow.ts'), 'export const flow = 1;\n');
      run(['add', '-A']);
      run(['commit', '-q', '-m', 'base']);
      run(['branch', 'base']);
      // The type change is made in the index (mode 120000), so no host needs the right to create a symlink.
      const blob = run(['hash-object', '-w', '--stdin'], 'elsewhere.ts');
      run(['update-index', '--cacheinfo', `120000,${blob},packages/ui/src/git-flow.ts`]);
      run(['commit', '-q', '-m', 'type change']);
      run(['checkout', 'HEAD', '--', 'packages/ui/src/git-flow.ts']);
      // The counterexample: the filter the planner used until 2026-12-15 lists nothing here.
      expect(run(['diff', '--name-only', '--no-renames', '--diff-filter=ACMRD', 'base', 'HEAD'])).toBe('');
      expect(run(['diff', '--name-status', '--no-renames', 'base', 'HEAD'])).toBe('T\tpackages/ui/src/git-flow.ts');
      const { files } = collectGitPaths(repo, 'base', { git: (args: string[]) => run(args) });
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
      if (cmd === 'diff --name-only --no-renames -z deadbeef') return 'docs/a b.md\0docs/c\nd.md\0';
      if (cmd.startsWith('diff --name-only --no-renames -z') || cmd === 'ls-files --others --exclude-standard -z') return '';
      throw new Error(`unexpected git ${cmd}`);
    };
    expect(collectGitPaths('/repo', 'main', { git }).files).toEqual(['docs/a b.md', 'docs/c\nd.md']);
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
