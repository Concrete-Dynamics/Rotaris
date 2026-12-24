/**
 * The planner's guard over the shared seams a reviewed change touched (`seam-guard.mjs`): a seam whose two sides are,
 * by Git object identity, exactly a recorded change's takes the areas its review named; anything else — another base,
 * another content (a line moved, reordered, added, removed or altered, a header-like line, the newline at the end),
 * another mode, a side missing or unreadable, an abbreviated id — stays the review it always was. A reviewed deletion
 * clears an absent file alone: never the file present, with any content, and never a file that could not be read.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AREAS } from './map.mjs';
import { classifyPath, collectGitPaths, parseArgs, planFor, seamReader } from './plan.mjs';
import { DELETED, REVIEWED_CHANGES, SEAM_PATHS, parseTreeEntry, reviewSeam, type ReviewedChange } from './seam-guard.mjs';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const PATH = 'apps/desktop/src/run-host/dispatch.ts';
const change = (path: string, before: { mode: string; blob: string }, after: { mode: string; blob: string }, areas = ['acp', 'run']): ReviewedChange[] =>
  [{ id: 'test-change', note: 'a test change', seams: { [path]: { areas, before, after } } }];
const RECORD = change(PATH, { mode: '100644', blob: A }, { mode: '100644', blob: B });
/** A recorded change's seam, found by the change's id: more than one change is recorded, and two may name one seam. */
const recordedSeam = (changeId: string, path: string) => REVIEWED_CHANGES.find((c) => c.id === changeId)!.seams[path]!;

describe('seam guard — identity', () => {
  it('clears exactly the recorded base and file, to the areas the review named', () => {
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '100644', blob: B } }, RECORD))
      .toEqual({ reviewed: true, areas: ['acp', 'run'], note: expect.stringContaining('a test change') });
  });

  it('counterexample — another file, another base, the two sides swapped, another mode', () => {
    const c = 'c'.repeat(40);
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '100644', blob: c } }, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining(`the file is 100644 ${c}`) });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: c }, after: { mode: '100644', blob: B } }, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining(`the base holds 100644 ${c}`) });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: B }, after: { mode: '100644', blob: A } }, RECORD)).toMatchObject({ reviewed: false });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '100755', blob: B } }, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining('100755') });
  });

  it('counterexample — a side missing or unreadable, an abbreviated or malformed id, a link', () => {
    expect(reviewSeam(PATH, null, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining('either side') });
    expect(reviewSeam(PATH, { before: null, after: { mode: '100644', blob: B } }, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining('base holds no') });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: null }, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining('could not be read') });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: DELETED }, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining('the file is deleted') });
    for (const after of [{ mode: '100644', blob: B.slice(0, 12) }, { mode: '100644', blob: B.toUpperCase() }, { mode: '120000', blob: B }, { mode: '160000', blob: B }]) {
      expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after }, change(PATH, { mode: '100644', blob: A }, after)), JSON.stringify(after)).toMatchObject({ reviewed: false, reason: expect.stringContaining('full id') });
    }
  });

  it('counterexample — a path no change names, a change naming an area the planner does not have', () => {
    expect(reviewSeam('apps/desktop/src/main/sentinel.ts', { before: { mode: '100644', blob: A }, after: { mode: '100644', blob: B } }, RECORD)).toMatchObject({ reviewed: false, reason: expect.stringContaining('not a seam') });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '100644', blob: B } }, change(PATH, { mode: '100644', blob: A }, { mode: '100644', blob: B }, ['acp', 'nowhere'])))
      .toMatchObject({ reviewed: false, reason: expect.stringContaining('nowhere') });
  });

  it('reads a tree entry as a blob\'s mode and full id, and nothing else as one', () => {
    expect(parseTreeEntry(`100644 blob ${A}\t${PATH}\0`, PATH)).toEqual({ mode: '100644', blob: A });
    expect(parseTreeEntry(`040000 tree ${A}\t${PATH}\0`, PATH)).toBeNull();
    expect(parseTreeEntry(`100644 blob ${A}\tother.ts\0`, PATH)).toBeNull();
    expect(parseTreeEntry('', PATH)).toBeNull();
  });
});

describe('seam guard — a reviewed deletion', () => {
  const GONE = change(PATH, { mode: '100644', blob: A }, DELETED);
  it('clears the file absent at the recorded base, as `git diff --raw` writes a deleted side', () => {
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: DELETED }, GONE)).toMatchObject({ reviewed: true, areas: ['acp', 'run'] });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '000000', blob: '0'.repeat(64) } }, GONE)).toMatchObject({ reviewed: true });
  });

  it('counterexample — the file still there, with the base content or any other, unreadable, or deleted from another base', () => {
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '100644', blob: A } }, GONE)).toMatchObject({ reviewed: false, reason: expect.stringContaining('not deleted') });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '100644', blob: B } }, GONE)).toMatchObject({ reviewed: false, reason: expect.stringContaining('not deleted') });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: null }, GONE)).toMatchObject({ reviewed: false, reason: expect.stringContaining('could not be read') });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: B }, after: DELETED }, GONE)).toMatchObject({ reviewed: false, reason: expect.stringContaining('the base holds 100644') });
    expect(reviewSeam(PATH, { before: null, after: DELETED }, GONE)).toMatchObject({ reviewed: false, reason: expect.stringContaining('base holds no') });
  });

  it('counterexample — a deleted side that is not exactly the null id, and a base recorded as deleted', () => {
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: { mode: '000000', blob: '0'.repeat(39) + '1' } }, GONE)).toMatchObject({ reviewed: false, reason: expect.stringContaining('full id') });
    expect(reviewSeam(PATH, { before: DELETED, after: DELETED }, GONE)).toMatchObject({ reviewed: false, reason: expect.stringContaining('at the base') });
    expect(reviewSeam(PATH, { before: { mode: '100644', blob: A }, after: DELETED }, change(PATH, DELETED, DELETED))).toMatchObject({ reviewed: false, reason: expect.stringContaining('no full id') });
  });
});

/** A scratch repository, read through the planner's own reader: the review's counterexamples, measured on git itself. */
describe('seam guard — through git, on a scratch repository', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const git = (root: string, ...args: string[]): string => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8' });
  const FILE = 'seam.ts';
  const BASE = "import './sentinel.js';\nimport './acp-bridge.js';\nimport './other.js';\n\nexport const x = 1;\n";
  const REVIEWED = "import './sentinel.js';\nimport './acp-bridge.js';\nimport './other.js';\nimport './acp-wiring.js';\n\nexport const x = 1;\n";

  function scratch() {
    const root = mkdtempSync(join(tmpdir(), 'seam-guard-'));
    dirs.push(root);
    git(root, 'init', '-q');
    writeFileSync(join(root, FILE), BASE);
    git(root, 'add', FILE);
    git(root, 'commit', '-q', '-m', 'base');
    const base = git(root, 'rev-parse', 'HEAD').trim();
    writeFileSync(join(root, FILE), REVIEWED);
    const record = change(FILE, parseTreeEntry(git(root, 'ls-tree', '-z', '--full-tree', base, '--', FILE), FILE)!, { mode: '100644', blob: git(root, 'hash-object', '--', FILE).trim() });
    const read = (text: string | null, at = base) => {
      if (text === null) unlinkSync(join(root, FILE)); else writeFileSync(join(root, FILE), text);
      return reviewSeam(FILE, seamReader(root, at, { paths: new Set([FILE]) })(FILE), record);
    };
    return { root, base, record, read };
  }

  it('clears the reviewed file at the reviewed base', () => {
    expect(scratch().read(REVIEWED)).toMatchObject({ reviewed: true, areas: ['acp', 'run'] });
  });

  it('counterexample — the mandatory second import moved below another, with every line kept', () => {
    const moved = "import './sentinel.js';\nimport './other.js';\nimport './acp-bridge.js';\nimport './acp-wiring.js';\n\nexport const x = 1;\n";
    expect(scratch().read(moved)).toMatchObject({ reviewed: false, reason: expect.stringContaining('the file is') });
  });

  it('counterexample — a content line that looks like a diff header, a line more, the newline at the end gone', () => {
    const s = scratch();
    expect(s.read(`${REVIEWED}--- a/x\n`)).toMatchObject({ reviewed: false });
    expect(s.read(`${REVIEWED}+++ b/x\n`)).toMatchObject({ reviewed: false });
    expect(s.read(`${REVIEWED}export const y = 2;\n`)).toMatchObject({ reviewed: false });
    expect(s.read(REVIEWED.slice(0, -1))).toMatchObject({ reviewed: false });
    expect(s.read(REVIEWED)).toMatchObject({ reviewed: true });
  });

  it('counterexample — the file deleted, or made executable', () => {
    const s = scratch();
    expect(s.read(null)).toMatchObject({ reviewed: false, reason: expect.stringContaining('deleted') });
    if (process.platform !== 'win32') {
      writeFileSync(join(s.root, FILE), REVIEWED);
      chmodSync(join(s.root, FILE), 0o755);
      const sides = seamReader(s.root, s.base, { paths: new Set([FILE]) })(FILE);
      expect(sides?.after?.mode).toBe('100755');
      expect(reviewSeam(FILE, sides, s.record)).toMatchObject({ reviewed: false, reason: expect.stringContaining('100755') });
    }
  });

  it('a recorded deletion through git: clears the file once it is gone, and not while it is there or unreadable', () => {
    const s = scratch();
    const gone = change(FILE, s.record[0]!.seams[FILE]!.before, DELETED);
    const read = () => reviewSeam(FILE, seamReader(s.root, s.base, { paths: new Set([FILE]) })(FILE), gone);
    writeFileSync(join(s.root, FILE), BASE);
    expect(read()).toMatchObject({ reviewed: false, reason: expect.stringContaining('not deleted') });
    unlinkSync(join(s.root, FILE));
    expect(seamReader(s.root, s.base, { paths: new Set([FILE]) })(FILE)?.after).toEqual(DELETED);
    expect(read()).toMatchObject({ reviewed: true });
    // A git that cannot answer for the file is no reading: the deletion is not cleared on it.
    const failing = seamReader(s.root, s.base, { paths: new Set([FILE]), run: () => { throw new Error('git failed'); } })(FILE);
    expect(failing).toEqual({ before: null, after: DELETED });
    expect(reviewSeam(FILE, failing, gone)).toMatchObject({ reviewed: false });
  });

  it('core.filemode=false: the index supplies the mode, never the content', () => {
    const s = scratch();
    git(s.root, 'config', 'core.filemode', 'false');
    if (process.platform !== 'win32') chmodSync(join(s.root, FILE), 0o755);
    expect(s.read(REVIEWED)).toMatchObject({ reviewed: true });
    git(s.root, 'add', FILE);
    expect(s.read(BASE)).toMatchObject({ reviewed: false });
    // The executable bit Git would commit (`git write-tree` stores 100755) while the file on disk stays 644.
    git(s.root, 'update-index', '--chmod=+x', FILE);
    if (process.platform !== 'win32') chmodSync(join(s.root, FILE), 0o644);
    expect(git(s.root, 'ls-tree', git(s.root, 'write-tree').trim(), '--', FILE)).toMatch(/^100755 /);
    expect(s.read(REVIEWED)).toMatchObject({ reviewed: false, reason: expect.stringContaining('100755') });
  });

  it('core.filemode=false: no regular stage-zero entry means no clearance, even with a regular file on disk', () => {
    const s = scratch();
    git(s.root, 'config', 'core.filemode', 'false');
    const blob = git(s.root, 'hash-object', '-w', '--', FILE).trim();
    git(s.root, 'update-index', '--cacheinfo', '120000', blob, FILE);
    expect(s.read(REVIEWED)).toMatchObject({ reviewed: false });
    git(s.root, 'update-index', '--force-remove', FILE);
    expect(s.read(REVIEWED)).toMatchObject({ reviewed: false });
  });

  it('core.filemode=false: refuses conflicted, malformed and ambiguous index readings', () => {
    const s = scratch();
    const regular = `100644 ${A} 0\t${FILE}\0`;
    for (const entry of [regular.replace(' 0\t', ' 2\t'), regular + regular, regular.replace(FILE, 'other.ts'), regular.replace(A, A.slice(0, 7)), regular.replace('100644', '160000')]) {
      const run = (args: string[]) => {
        if (args[0] === 'config') return 'false';
        if (args[0] === 'ls-files') return entry;
        return git(s.root, ...args);
      };
      expect(seamReader(s.root, s.base, { paths: new Set([FILE]), run })(FILE)?.after, JSON.stringify(entry)).toBeNull();
    }
  });

  it('counterexample — git answering ENOENT for a file that is there is no reading, never the deleted side', () => {
    const s = scratch();
    const gone = change(FILE, s.record[0]!.seams[FILE]!.before, DELETED);
    const run = (args: string[]) => {
      if (args[0] === 'hash-object') throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' });
      return git(s.root, ...args);
    };
    const sides = seamReader(s.root, s.base, { paths: new Set([FILE]), run })(FILE);
    expect(sides?.after).toBeNull();
    expect(reviewSeam(FILE, sides, gone)).toMatchObject({ reviewed: false, reason: expect.stringContaining('could not be read') });
  });

  it('counterexample — the base moved on: main changed the seam, so the review is owed again', () => {
    const s = scratch();
    writeFileSync(join(s.root, FILE), `${BASE}// main moved\n`);
    git(s.root, 'commit', '-q', '-am', 'main moved');
    const moved = git(s.root, 'rev-parse', 'HEAD').trim();
    expect(s.read(REVIEWED, moved)).toMatchObject({ reviewed: false, reason: expect.stringContaining('the base holds') });
  });
});

describe('seam guard — the planner', () => {
  describe('PD-MCP-006: main\'s composition root', () => {
    const MAIN = 'apps/desktop/src/main/index.ts';
    const seam = recordedSeam('PD-MCP-006', MAIN);
    it('takes the ACP wiring\'s cleared areas beside the rule\'s own views, in place of the review', () => {
      const cleared = classifyPath(MAIN, { seam: { before: seam.before, after: seam.after } });
      expect(cleared.review).toBeNull();
      expect(cleared.areas).toEqual(expect.arrayContaining(['acp', 'configStartup', 'driver', 'run', 'tools']));
      expect(cleared.notes.join(' ')).toMatch(/exactly the ACP surface's reviewed wiring/);
    });

    it('keeps main\'s review, with the guard\'s reason, for any other identity, and without a reading at all (`--files`)', () => {
      const other = classifyPath(MAIN, { seam: { before: seam.before, after: { mode: '100644', blob: 'f'.repeat(40) } } });
      expect(other.review).toMatch(/runCommand table is a shared seam.*not PD-MCP-006's reviewed change/);
      expect(classifyPath(MAIN).review).toMatch(/runCommand table is a shared seam/);
    });
  });

  it('PD-CONFIG-012-r3: the money chip\'s link target clears the renderer root for the composer and Settings suites alone', () => {
    const ROOT = 'apps/desktop/src/renderer/main.tsx';
    const seam = recordedSeam('PD-CONFIG-012-r3', ROOT);
    const cleared = classifyPath(ROOT, { seam: { before: seam.before, after: seam.after } });
    expect(cleared.review).toBeNull();
    expect(cleared.areas).toEqual(expect.arrayContaining(['composer', 'configStartup', 'themeLayout']));
    expect(classifyPath(ROOT, { seam: { before: seam.before, after: seam.before } }).review).toMatch(/not PD-CONFIG-012-r3's reviewed change/);
  });

  describe('PD-WORKSPACE-010-r3: the renderer root, the ui barrel, the deleted dialog', () => {
    const ROOT = 'apps/desktop/src/renderer/main.tsx';
    const seam = recordedSeam('PD-WORKSPACE-010-r3', ROOT);
    it('takes every main-window suite for the renderer root beside the rule\'s own views, in place of the review', () => {
      const cleared = classifyPath(ROOT, { seam: { before: seam.before, after: seam.after } });
      expect(cleared.review).toBeNull();
      expect(cleared.areas).toEqual(expect.arrayContaining(['configStartup', 'themeLayout', 'composer', 'run', 'tools', 'driver']));
      expect(cleared.proofs).toEqual(expect.arrayContaining(['onboarding-proof', 'theme-proof', 'resilience-proof']));
      expect(cleared.views).toContain('docs/architecture/views/04-seams.md');
      expect(cleared.notes.join(' ')).toMatch(/exactly the first-launch theme moved into the setup/);
    });

    it('keeps the renderer root\'s review, with the guard\'s reason, for any other identity, and without a reading at all (`--files`)', () => {
      const other = classifyPath(ROOT, { seam: { before: seam.before, after: { mode: '100644', blob: 'f'.repeat(40) } } });
      expect(other.review).toMatch(/main window composition root.*not PD-WORKSPACE-010-r3's reviewed change/);
      expect(classifyPath(ROOT).review).toMatch(/main window composition root/);
    });

    it('clears the dialog\'s deletion only as a deletion, and the barrel only at its recorded content', () => {
      const dialog = recordedSeam('PD-WORKSPACE-010-r3', 'packages/ui/src/ThemeChoiceDialog.tsx');
      expect(classifyPath('packages/ui/src/ThemeChoiceDialog.tsx', { seam: { before: dialog.before, after: DELETED } }).review).toBeNull();
      expect(classifyPath('packages/ui/src/ThemeChoiceDialog.tsx', { seam: { before: dialog.before, after: dialog.before } }).review).toMatch(/not deleted/);
      const barrel = recordedSeam('PD-WORKSPACE-010-r3', 'packages/ui/src/index.ts');
      expect(classifyPath('packages/ui/src/index.ts', { seam: { before: barrel.before, after: barrel.after } }).review).toBeNull();
      expect(classifyPath('packages/ui/src/index.ts', { seam: { before: barrel.before, after: barrel.before } }).review).toMatch(/ui package file with no specific rule/);
    });

    it.skipIf(process.platform === 'win32')('counterexample — a Git path spelled with a backslash folds onto a seam, and is never cleared by its reading', () => {
      const DIALOG = 'packages/ui/src/ThemeChoiceDialog.tsx';
      const dialog = recordedSeam('PD-WORKSPACE-010-r3', DIALOG);
      const root = mkdtempSync(join(tmpdir(), 'seam-guard-alias-'));
      const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
      try {
        git('init', '-q');
        writeFileSync(join(root, 'README.md'), 'base\n');
        git('add', 'README.md');
        git('commit', '-q', '-m', 'base');
        git('branch', 'base');
        // On Linux `packages\ui` is one directory's name: Git lists `packages\ui/src/ThemeChoiceDialog.tsx`, another file.
        mkdirSync(join(root, 'packages\\ui', 'src'), { recursive: true });
        writeFileSync(join(root, 'packages\\ui', 'src', 'ThemeChoiceDialog.tsx'), 'export const anything = 1;\n');
        git('add', '-A');
        expect(git('diff', '--cached', '--name-only', '-z', 'base')).toBe('packages\\ui/src/ThemeChoiceDialog.tsx\0');
        const collected = collectGitPaths(root, 'base');
        expect(collected.files).toEqual([DIALOG]);
        expect(collected.aliased).toEqual([DIALOG]);
        // The seam's own reading is the reviewed deletion; the file Git named is not that seam, so it is not asked.
        const asked: string[] = [];
        const plan = planFor(collected.files, { aliases: collected.aliased, seams: (p) => { asked.push(p); return { before: dialog.before, after: DELETED }; } });
        expect(asked).toEqual([]);
        expect(plan.review).toEqual([{ path: DIALOG, reason: expect.any(String) }]);
        // The same path read with no aliases is cleared, so the refusal above is the alias's alone.
        expect(planFor(collected.files, { seams: () => ({ before: dialog.before, after: DELETED }) }).review).toEqual([]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
      // `--files` still reads a Windows path as the seam it names, and reads no side, so it stays review.
      const files = parseArgs(['--files', 'packages\\ui\\src\\ThemeChoiceDialog.tsx']).files!;
      expect(files).toEqual([DIALOG]);
      expect(planFor(files).review).toEqual([{ path: DIALOG, reason: expect.any(String) }]);
    });
  });

});

describe('seam guard — #216, nine production pins reviewed together', () => {
  const files = ['package.json', 'pnpm-workspace.yaml', 'apps/desktop/package.json', 'packages/agent-tools/package.json', 'packages/model/package.json', 'pnpm-lock.yaml'];
  const seams = (path: string) => recordedSeam('production-pins-216', path);

  it('plans the complete suites, including the official ACP client and installed Linux acceptance', () => {
    const plan = planFor(files, { seams });
    expect(plan.review).toEqual([]);
    expect(plan.unknown).toEqual([]);
    expect(plan.areas).toEqual(['acp', 'configStartup', 'run', 'tooling', 'tools']);
    expect(plan.proofs).toEqual([...new Set(plan.areas.flatMap((id) => AREAS[id]!.proofs))].sort());
    expect(plan.proofs).toEqual(expect.arrayContaining(['acp-proof', 'mcp-proof', 'fetch-proof', 'git-proof', 'linux-acceptance-proof']));
    expect(planFor([...files, PATH], { seams: (p) => p === PATH ? null : seams(p) }).review).toEqual([{ path: PATH, reason: expect.any(String) }]);
  });

  it('keeps review without a diff, with any member missing, aliased or changed on either side, even the lockfile', () => {
    expect(planFor(files).review.map((r) => r.path)).toEqual(files.slice(0, 2));
    for (const path of files) {
      expect(planFor(files.filter((p) => p !== path), { seams }).review, path).not.toEqual([]);
      expect(planFor(files, { seams, aliases: [path] }).review, path).not.toEqual([]);
      for (const side of ['before', 'after'] as const) {
        const changed = { ...seams(path), [side]: { mode: '100644', blob: A } };
        const plan = planFor(files, { seams: (p) => p === path ? changed : seams(p) });
        expect(plan.review.map((r) => r.path), `${path}: ${side}`).toEqual(files.slice(0, 2));
      }
    }
  });

  it.each([
    { paths: ['apps/desktop/package.json'] },
    { paths: ['apps/desktop/package.json', 'pnpm-lock.yaml'] },
  ])('keeps acp-proof for the exact SDK pin without the root manifests: $paths', ({ paths }) => {
    const plan = planFor(paths, { seams });
    expect(plan.proofs).toContain('acp-proof');
    expect(plan.notes).not.toContainEqual(expect.stringContaining('exactly the nine production-group pins'));
  });

  it('does not turn a standalone desktop release into a pin review', () => {
    const plan = planFor(['apps/desktop/package.json'], { seams: () => RECORD[0]!.seams[PATH]! });
    expect(plan.review).toEqual([]);
    expect(plan.areas).toEqual(['configStartup']);
  });
});

describe('seam guard — the 2026-12-24 dependency overrides reviewed together', () => {
  const files = ['pnpm-workspace.yaml', 'pnpm-lock.yaml'];
  const seams = (path: string) => recordedSeam('dependency-overrides-1224', path);

  it('plans the complete suites, including installed Linux acceptance and the package build', () => {
    const plan = planFor(files, { seams });
    expect(plan.review).toEqual([]);
    expect(plan.unknown).toEqual([]);
    expect(plan.areas).toEqual(['configStartup', 'tooling', 'tools']);
    expect(plan.proofs).toEqual([...new Set(plan.areas.flatMap((id) => AREAS[id]!.proofs))].sort());
    expect(plan.proofs).toEqual(expect.arrayContaining(['git-proof', 'linux-acceptance-proof']));
  });

  it('keeps review for either file alone, either side changed, or a missing member: no general clearance for overrides', () => {
    const lockAlone = planFor(files.slice(1), { seams });
    expect(lockAlone.review).toEqual([]);
    expect(lockAlone.areas).toEqual(['tooling']);
    expect(lockAlone.proofs).not.toContain('linux-acceptance-proof');
    expect(lockAlone.notes.join(' ')).not.toMatch(/exactly the hono/);
    expect(planFor(files, { seams, aliases: ['pnpm-workspace.yaml'] }).review).not.toEqual([]);
    for (const path of files) {
      if (path === 'pnpm-workspace.yaml') expect(planFor([path], { seams }).review.map((r) => r.path), path).toEqual([path]);
      for (const side of ['before', 'after'] as const) {
        const changed = { ...seams(path), [side]: { mode: '100644', blob: A } };
        const plan = planFor(files, { seams: (p) => p === path ? changed : seams(p) });
        expect(plan.review.map((r) => r.path), `${path}: ${side}`).toEqual(['pnpm-workspace.yaml']);
        expect(plan.notes.join(' '), `${path}: ${side}`).not.toMatch(/exactly the hono/);
      }
    }
  });
});

describe('seam guard — the recorded change', () => {
  it('names each seam once per change, by full ids of regular files on both sides that differ, and areas the planner has', () => {
    for (const recorded of REVIEWED_CHANGES) {
      for (const [path, seam] of Object.entries(recorded.seams)) {
        for (const side of seam.after === DELETED ? [seam.before] : [seam.before, seam.after]) {
          expect(side.blob, path).toMatch(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
          expect(['100644', '100755'], path).toContain(side.mode);
        }
        expect(seam.before.blob, path).not.toBe(seam.after.blob);
        for (const area of seam.areas) expect(area in AREAS, `${path}: ${area}`).toBe(true);
      }
    }
    // Two changes may name one seam (the renderer root is PD-MCP-006's and PD-WORKSPACE-010-r3's): the guard reads it once.
    expect([...SEAM_PATHS].sort()).toEqual([...new Set(REVIEWED_CHANGES.flatMap((c) => Object.keys(c.seams)))].sort());
  });
});
