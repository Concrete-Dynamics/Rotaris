/**
 * The back-pointer gate, over texts and over a throwaway git repository. Two halves, as its siblings
 * (`check-conflict-markers.test.ts`) are written: the pure rule, where the shapes it must fail and the lookalikes it
 * must pass are pinned one by one, and the repository walk, where the tracked file is what decides.
 *
 * The case that justifies the gate is `defect`: the change that moved three shipped defaults left the blank line after a
 * note unwritten, and Markdown rendered the requirement below it as a lazy continuation of that note's blockquote — in
 * `docs/spec/02-run-monitoring-steering/03-12-elapsed-time.md`, where the note on the per-agent timeout swallowed the
 * requirement that follows it. Nothing failed — not the gate, not a reader of the file. The `lookalikes` cases are the
 * other half of the work: this rule reports the corpus's own conventions (a note under a requirement's line, a note
 * inside a list item) unless they are pinned as passing, and a gate that reports the corpus is worse than no gate.
 *
 * **This file therefore spells no requirement identifier, and `ids` below is why.** Two gates in `pnpm lint` read this
 * file's *text* rather than what it does, and they pull in opposite directions:
 *
 *  - `rotaris/requirement-citations-resolve` (`tools/eslint-rules/index.js`) fails any identifier that `pnpm symbols`
 *    does not define, so a fixture cannot borrow a real one and a made-up one is an error too; and
 *  - `tools/requirement-coverage/coverage.mjs` counts every identifier written in a tracked file under `packages/`,
 *    `apps/` or `tools/` as a **citation** of it, so a fixture holding a real identifier credits a requirement nobody
 *    implements and moves the `--check` ratchet.
 *
 * Building the identifiers at run time satisfies both, because neither reads what a template literal evaluates to. The
 * domain is `ZZZ` — one no specification holds — so a reader who sees one in a failure message is not misled. What
 * happened when the fixtures borrowed real identifiers, and why the two gates cannot both be satisfied by a literal, is
 * in `docs/defects/a-test-fixture-that-names-a-real-requirement-id-credits-a-citation-nobody-made.md`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SWALLOWED, checkRepository, swallowedIn } from './check-note-blocks.mjs';

/**
 * A requirement- or directive-shaped identifier, assembled at run time so that this file's text contains none. `ZZZ`
 * names no domain the specification has, which is the point: a fixture is a mention, never a citation.
 */
const ids = (domain: string, n: number, kind: 'REQ' | 'PD' = 'REQ'): string => `${kind}-${domain}-${String(n).padStart(3, '0')}`;

/** The defect itself: a note, and the requirement after it with no blank line between. */
const defect = [
  `**${ids('ZZZ', 70)}** — The iteration limit MUST default to 20.`,
  `  > **Narrowed by \`${ids('ZZZ', 15, 'PD')}\`, 2026-11-30.** The figure moves: the shipped default is **35**.`,
  `**${ids('ZZZ', 71)}** — Queued prompts extend a finishing run.`,
  '',
].join('\n');

/** The same, repaired: one blank line ends the blockquote. */
const repaired = [
  `**${ids('ZZZ', 70)}** — The iteration limit MUST default to 20.`,
  `  > **Narrowed by \`${ids('ZZZ', 15, 'PD')}\`, 2026-11-30.** The figure moves: the shipped default is **35**.`,
  '',
  `**${ids('ZZZ', 71)}** — Queued prompts extend a finishing run.`,
  '',
].join('\n');

describe('swallowedIn — the block a note runs into, and the conventions it must leave alone', () => {
  it('names a requirement that would render inside the note above it', () => {
    expect(swallowedIn(defect)).toEqual([{ line: 3, kind: 'a paragraph beginning with bold text' }]);
  });

  it('names a table row and a heading, the other two blocks that begin a line', () => {
    expect(swallowedIn('> a note\n| Key | Default |\n')).toEqual([{ line: 2, kind: 'a table row' }]);
    expect(swallowedIn('> a note\n## Count\n')).toEqual([{ line: 2, kind: 'a heading' }]);
  });

  it('passes the repaired text, and a note the next line continues', () => {
    expect(swallowedIn(repaired)).toEqual([]);
    expect(swallowedIn('> a note\n> continued, still in the quote\n')).toEqual([]);
  });

  it("passes the corpus's own conventions: a note under a requirement, and one inside a list item", () => {
    // A note directly under the requirement it narrows is how `docs/spec/` is written (README.md), and a note nested in
    // a list item is closed by the next `- ` item at column 0 without a blank line. Both pass.
    const underRequirement = `**${ids('ZZZ', 38)}** — Several surfaces.\n  > **Narrowed by \`${ids('ZZZ', 9, 'PD')}\`.** Two are left.\n\n- **${ids('ZZZ', 39)}** —\n`;
    const inListItem = `- **${ids('ZZZ', 3)}** — The original prompt.\n  > **Narrowed by \`${ids('ZZZ', 16, 'PD')}\`.** As stated.\n- **${ids('ZZZ', 150)}** — Given the same task.\n`;
    expect(swallowedIn(underRequirement)).toEqual([]);
    expect(swallowedIn(inListItem)).toEqual([]);
  });

  it('allows the three spaces Markdown permits before a quote marker, and a CRLF file', () => {
    expect(swallowedIn('   > a note\n**bold**\n')).toEqual([{ line: 2, kind: 'a paragraph beginning with bold text' }]);
    expect(swallowedIn('> a note\r\n**bold**\r\n')).toEqual([{ line: 2, kind: 'a paragraph beginning with bold text' }]);
    // Four spaces is an indented code block, not a quote, so nothing follows from it.
    expect(swallowedIn('    > not a quote\n**bold**\n')).toEqual([]);
  });

  it('passes a text with no blockquote at all', () => {
    expect(swallowedIn('# Plain\n\nNothing here.\n')).toEqual([]);
    expect(swallowedIn(`**${ids('ZZZ', 1)}** — A rule.\n**${ids('ZZZ', 2)}** — Another.\n`)).toEqual([]);
  });

  it('names each block it knows, so a shape added to the list is exercised', () => {
    expect(SWALLOWED.map((s: { name: string }) => s.name)).toEqual([
      'a paragraph beginning with bold text',
      'a table row',
      'a heading',
    ]);
  });
});

describe('checkRepository — over the tracked files of a git checkout', () => {
  let root: string;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'note-blocks-'));
    git('init', '-q');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('fails a tracked Markdown file holding the defect, naming file, line and shape', () => {
    writeFileSync(join(root, 'elapsed-time.md'), defect);
    git('add', '.');
    expect(checkRepository(root)).toEqual([
      { path: 'elapsed-time.md', line: 3, kind: 'a paragraph beginning with bold text' },
    ]);
  });

  it('passes the repaired file, the conventions, and a file with no blockquote', () => {
    writeFileSync(join(root, 'repaired.md'), repaired);
    writeFileSync(join(root, 'list.md'), `- **${ids('ZZZ', 3)}** — A rule.\n  > **Narrowed by \`${ids('ZZZ', 16, 'PD')}\`.** As stated.\n- **${ids('ZZZ', 150)}** — Another.\n`);
    writeFileSync(join(root, 'plain.json'), '{ "a": 1 }\n');
    git('add', '.');
    expect(checkRepository(root)).toEqual([]);
  });

  it('reads only tracked files: an untracked file holding the defect is not reported', () => {
    writeFileSync(join(root, 'tracked.md'), repaired);
    git('add', 'tracked.md');
    writeFileSync(join(root, 'untracked.md'), defect);
    expect(checkRepository(root)).toEqual([]);
    git('add', 'untracked.md');
    expect(checkRepository(root)!.map((p: { path: string }) => p.path)).toEqual(['untracked.md']);
  });

  it('reports a tracked file it cannot read rather than passing it', () => {
    writeFileSync(join(root, 'gone.md'), repaired);
    git('add', 'gone.md');
    unlinkSync(join(root, 'gone.md'));
    const problems = checkRepository(root);
    expect(problems).toHaveLength(1);
    expect(problems![0]).toMatchObject({ path: 'gone.md' });
    expect(problems![0]).toHaveProperty('unreadable');
  });

  it('answers null outside a git checkout, as the sibling gates do', () => {
    const bare = mkdtempSync(join(tmpdir(), 'note-blocks-nogit-'));
    try {
      expect(checkRepository(bare)).toBeNull();
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });
});
