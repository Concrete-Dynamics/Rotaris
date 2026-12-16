/**
 * The planner's guard over the shared seams a reviewed change touched (`seam-guard.mjs`): a seam's diff that is exactly a
 * recorded change's for that path takes the areas its review named; anything else — a line more, a line fewer, a line
 * altered, a file created, deleted or binary, an unread diff, a path no change names — stays the review it always was.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AREAS } from './map.mjs';
import { classifyPath } from './plan.mjs';
import { REVIEWED_CHANGES, SEAM_DIFF_ARGS, SEAM_PATHS, parsePatch, readReviewedLines, reviewSeam } from './seam-guard.mjs';

const root = join(__dirname, '..', '..');
const read = (path: string): string | null => { try { return readFileSync(join(root, path), 'utf8'); } catch { return null; } };
const PATH = 'apps/desktop/src/run-host/dispatch.ts';
const section = (path: string, body: string[]): string => [`diff --git a/${path} b/${path}`, 'index 1111111..2222222 100644', `--- a/${path}`, `+++ b/${path}`, ...body, ''].join('\n');
const CHANGE = section(PATH, [
  '@@ -309 +309 @@ export async function dispatch(',
  "-      const r = sessions.start(s.dal!, s.root, req.prompt, { sessionId });",
  "+      const r = sessions.start(s.dal!, s.root, req.prompt, { sessionId, ...(req.permissionMode === undefined ? {} : { permissionMode: req.permissionMode }) });",
  '@@ -550,0 +551 @@ export async function dispatch(',
  '+      // PD-MCP-006 clause 8: the client\'s choices.',
]);
const reviewed = { 'PD-MCP-006': parsePatch(CHANGE) };

describe('seam guard — what it reads', () => {
  it('reads a seam through git\'s zero-context diff, with the arguments its reviewed patch was written with', () => {
    expect([...SEAM_DIFF_ARGS]).toEqual(['diff', '--no-color', '--no-ext-diff', '--diff-algorithm=myers', '--no-indent-heuristic', '-U0']);
  });

  it('parses each path\'s removed and added lines, and a created, deleted or binary file', () => {
    expect(parsePatch(CHANGE)[PATH]).toEqual({ removed: [expect.stringContaining('{ sessionId });')], added: [expect.stringContaining('permissionMode'), expect.stringContaining('PD-MCP-006')], created: false, deleted: false, binary: false });
    const created = section('a.ts', ['new file mode 100644', '@@ -0,0 +1 @@', '+x']);
    expect(parsePatch(created)['a.ts']).toMatchObject({ created: true, added: ['x'] });
    expect(parsePatch(section('b.ts', ['deleted file mode 100644']))['b.ts']).toMatchObject({ deleted: true });
    expect(parsePatch(section('c.png', ['Binary files a/c.png and b/c.png differ']))['c.png']).toMatchObject({ binary: true });
  });
});

describe('seam guard — exactly the reviewed change', () => {
  it('clears it to the areas its review named', () => {
    expect(reviewSeam(PATH, CHANGE, reviewed)).toEqual({ reviewed: true, areas: ['acp', 'composer', 'run', 'tools'], note: expect.stringContaining('PD-MCP-006') });
  });

  it('clears it whichever way git aligned a line it could place in two spots, and with CRLF line ends', () => {
    const reordered = section(PATH, ['@@ -550,0 +551 @@', '+      // PD-MCP-006 clause 8: the client\'s choices.', '@@ -309 +309 @@',
      "-      const r = sessions.start(s.dal!, s.root, req.prompt, { sessionId });",
      "+      const r = sessions.start(s.dal!, s.root, req.prompt, { sessionId, ...(req.permissionMode === undefined ? {} : { permissionMode: req.permissionMode }) });"]);
    expect(reviewSeam(PATH, reordered, reviewed)).toMatchObject({ reviewed: true });
    expect(reviewSeam(PATH, CHANGE.replace(/\n/g, '\r\n'), reviewed)).toMatchObject({ reviewed: true });
  });
});

describe('seam guard — counterexamples stay review', () => {
  const lines = CHANGE.split('\n');
  it('a line added beside the reviewed change', () => {
    const more = CHANGE.replace('@@ -550,0', '@@ -10,0 +10 @@\n+import { danger } from \'./x.js\';\n@@ -550,0');
    expect(reviewSeam(PATH, more, reviewed)).toMatchObject({ reviewed: false, reason: expect.stringContaining('differs from PD-MCP-006') });
  });

  it('a line removed beside it, or the change only in part', () => {
    expect(reviewSeam(PATH, CHANGE.replace('@@ -550,0', '@@ -20 +19,0 @@\n-  log(\'x\');\n@@ -550,0'), reviewed)).toMatchObject({ reviewed: false });
    expect(reviewSeam(PATH, lines.filter((l) => !l.includes('PD-MCP-006')).join('\n'), reviewed)).toMatchObject({ reviewed: false });
  });

  it('a reviewed line altered, by a single space', () => {
    expect(reviewSeam(PATH, CHANGE.replace('{ sessionId, ...', '{ sessionId,  ...'), reviewed)).toMatchObject({ reviewed: false });
  });

  it('the seam created, deleted or binary; an unread diff; a diff naming another path; a path no change names', () => {
    expect(reviewSeam(PATH, CHANGE.replace('index 1111111', 'new file mode 100644\nindex 1111111'), reviewed)).toMatchObject({ reviewed: false, reason: expect.stringContaining('created') });
    expect(reviewSeam(PATH, CHANGE.replace('index 1111111', 'deleted file mode 100644\nindex 1111111'), reviewed)).toMatchObject({ reviewed: false, reason: expect.stringContaining('deleted') });
    expect(reviewSeam(PATH, null, reviewed)).toMatchObject({ reviewed: false, reason: expect.stringContaining('could not be read') });
    expect(reviewSeam(PATH, section('other.ts', ['+x']), reviewed)).toMatchObject({ reviewed: false, reason: expect.stringContaining('names no change') });
    expect(reviewSeam('apps/desktop/src/main/sentinel.ts', CHANGE, reviewed)).toMatchObject({ reviewed: false, reason: expect.stringContaining('not a seam') });
    expect(reviewSeam(PATH, CHANGE, {})).toMatchObject({ reviewed: false, reason: expect.stringContaining('holds no change') });
  });

  it('a recorded change naming an area the planner does not have', () => {
    const bogus = [{ id: 'PD-MCP-006', patch: 'x', note: 'n', areas: { [PATH]: ['acp', 'nowhere'] } }];
    expect(reviewSeam(PATH, CHANGE, reviewed, bogus)).toMatchObject({ reviewed: false, reason: expect.stringContaining('nowhere') });
  });
});

describe('seam guard — the planner', () => {
  const rule = 'run-host dispatch is a shared seam';
  it('takes the cleared areas beside the rule\'s own views, in place of the review', () => {
    const cleared = classifyPath(PATH, { seam: { diff: CHANGE, reviewed } });
    expect(cleared.review).toBeNull();
    expect(cleared.areas).toEqual(expect.arrayContaining(['acp', 'composer', 'run', 'tools']));
    expect(cleared.notes.join(' ')).toMatch(/exactly the ACP surface's reviewed wiring/);
  });

  it('keeps the review, with the guard\'s reason, for any other change, and without a reading at all (`--files`)', () => {
    const other = classifyPath(PATH, { seam: { diff: CHANGE.replace('{ sessionId, ...', '{ sessionId,  ...'), reviewed } });
    expect(other.review).toMatch(new RegExp(`${rule}.*differs from PD-MCP-006`));
    expect(classifyPath(PATH).review).toMatch(rule);
  });
});

describe('seam guard — the recorded change', () => {
  const lines = readReviewedLines(read);
  it('every seam a change names is in its patch, with a change, and every area it names exists', () => {
    for (const change of REVIEWED_CHANGES) {
      const inPatch = Object.keys(lines[change.id] ?? {}).sort();
      expect(inPatch, change.id).toEqual(Object.keys(change.areas).sort());
      for (const [path, areas] of Object.entries(change.areas)) {
        const l = lines[change.id]![path]!;
        expect(l.added.length + l.removed.length, path).toBeGreaterThan(0);
        expect(l.created || l.deleted || l.binary, path).toBe(false);
        for (const id of areas) expect(id in AREAS, `${path}: ${id}`).toBe(true);
      }
    }
    expect([...SEAM_PATHS].sort()).toEqual(REVIEWED_CHANGES.flatMap((c) => Object.keys(c.areas)).sort());
  });

  it('a seam\'s own section of the patch clears it, and a section with one line more does not', () => {
    const patch = read(REVIEWED_CHANGES[0]!.patch)!;
    const index = patch.split(/(?=^diff --git )/m).find((s) => s.startsWith('diff --git a/apps/desktop/src/main/index.ts '))!;
    expect(reviewSeam('apps/desktop/src/main/index.ts', index, lines)).toMatchObject({ reviewed: true, areas: ['acp', 'configStartup', 'driver', 'run', 'tools'] });
    expect(reviewSeam('apps/desktop/src/main/index.ts', `${index}@@ -1,0 +1 @@\n+import './elsewhere.js';\n`, lines)).toMatchObject({ reviewed: false });
  });
});
