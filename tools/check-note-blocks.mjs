#!/usr/bin/env node
// A back-pointer note never swallows the block that follows it.
//
// `docs/spec/` states a directive's back-pointer as a blockquote at the definition it names (docs/spec/README.md), and
// the block after it — the next requirement, a table, a heading — is separated from it by a blank line. Stop the blank
// line being written and Markdown does not report anything: a line of ordinary paragraph text, a `**bold**` run, a
// table row or a heading directly under a blockquote line is a *lazy continuation* of that quote, so the next
// requirement is rendered inside the previous note's grey block and the two become one paragraph. No reader of the
// file can see it, no test parsed it, and `pnpm check` passed over it: the change that moved three shipped defaults
// (PD-CONFIG-015), on 2026-11-30, left exactly that between two requirements of `02-run-monitoring-steering/03-12`,
// where the note on the per-agent timeout swallowed the requirement after it whole.
//
// **These comments name no requirement identifiers, and neither may any added here.** The two gates that read them pull
// in opposite directions, and the note this file's own defect is filed in says it in full: `pnpm lint`'s
// `rotaris/requirement-citations-resolve` fails an identifier no specification defines, while
// `tools/requirement-coverage/coverage.mjs` counts an identifier written here as a *citation* of it and moves a ratchet
// that only tightens. So a comment describing a defect becomes traceability that is not there, and a made-up identifier
// is an error. The identifiers live in
// `docs/defects/a-test-fixture-that-names-a-real-requirement-id-credits-a-citation-nobody-made.md`, which neither gate
// reads; and the fixtures in the test beside this one assemble theirs at run time for the same reason.
//
// The rule is deliberately narrow. It fires only on a blockquote line followed *immediately* by a line that begins a
// different block — bold-run paragraph, table row, heading. A note under a requirement's line is the corpus's own
// convention and is untouched; and a note nested inside a list item (`  > …` under a `- **…**` line) is closed by the
// next list item at column 0 without a blank line, so that too passes. Every one of the three shapes below occurs zero
// times in this repository's tracked Markdown, which is what makes it a rule rather than a preference.
//
// Runs as part of `pnpm lint`, over tracked `*.md` files. One `git ls-files` call; only files that hold a `> ` line
// are read.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The line shapes a blockquote must not run into. Each is a block that Markdown begins with a blank line and that a
 * lazy continuation instead folds into the quote above it.
 * @type {readonly { readonly name: string, readonly test: (line: string) => boolean }[]}
 */
export const SWALLOWED = Object.freeze([
  { name: 'a paragraph beginning with bold text', test: (line) => line.startsWith('**') },
  { name: 'a table row', test: (line) => line.startsWith('|') },
  { name: 'a heading', test: (line) => line.startsWith('#') },
]);

/** True for a line that is a blockquote line: `>` first, allowing up to the three spaces Markdown permits. */
/** @param {string} line */
const isQuoteLine = (line) => /^ {0,3}>/.test(line);

/**
 * Every place a blockquote runs straight into the block after it, as `{ line, kind }` with a 1-based line number of
 * the following line. `text`'s line endings may be either; a trailing `\r` is not part of the line's content.
 * @param {string} text
 * @returns {{ line: number, kind: string }[]}
 */
export function swallowedIn(text) {
  /** @type {{ line: number, kind: string }[]} */
  const found = [];
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const previous = (lines[i - 1] ?? '').replace(/\r$/, '');
    if (!isQuoteLine(previous)) continue;
    const line = (lines[i] ?? '').replace(/\r$/, '');
    for (const shape of SWALLOWED) {
      if (shape.test(line)) {
        found.push({ line: i + 1, kind: shape.name });
        break;
      }
    }
  }
  return found;
}

/**
 * Every tracked `*.md` file's swallowed blocks, each as `{ path, line, kind }`, or `null` when `root` is not a git
 * checkout (a packaged tarball, a sandbox) — as `check-line-endings.mjs` answers, since a lint with no checkout has no
 * question to answer. A tracked file the check cannot read is a problem of its own (`{ path, unreadable: reason }`),
 * never a silent pass.
 * @typedef {{ path: string, line: number, kind: string } | { path: string, unreadable: string }} Problem
 * @param {string} root
 * @returns {Problem[] | null}
 */
export function checkRepository(root) {
  /** @type {string} */
  let listing;
  try {
    listing = execFileSync('git', ['ls-files', '-z', '*.md'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null;
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr).trim() : '';
    if (/not a git repository/i.test(stderr)) return null;
    throw new Error(`git ls-files failed: ${stderr.split('\n')[0] ?? ''}`);
  }
  /** @type {Problem[]} */
  const problems = [];
  for (const path of listing.split('\0')) {
    if (path === '') continue;
    let text;
    try {
      text = readFileSync(join(root, path), 'utf8');
    } catch (error) {
      problems.push({ path, unreadable: error instanceof Error ? error.message : String(error) });
      continue;
    }
    // A file with no blockquote line has nothing to check; `> ` is the only prefix this test can be about.
    if (!/^ {0,3}>/m.test(text)) continue;
    for (const { line, kind } of swallowedIn(text)) problems.push({ path, line, kind });
  }
  return problems;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  let problems;
  try {
    problems = checkRepository(join(import.meta.dirname, '..'));
  } catch (error) {
    console.error(`check-note-blocks: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  if (problems === null) {
    console.log('check-note-blocks: not a git checkout, skipped');
  } else if (problems.length > 0) {
    console.error(`check-note-blocks: ${problems.length} back-pointer note(s) run into the block after them:`);
    for (const p of problems) {
      if ('unreadable' in p) console.error(`  ${p.path}: could not be read (${p.unreadable})`);
      else console.error(`  ${p.path}:${p.line}: ${p.kind} directly under a blockquote line`);
    }
    console.error('');
    console.error('Insert the blank line that ends the blockquote (docs/spec/README.md: a back-pointer stands at the');
    console.error('definition it names, as its own block). Without it Markdown renders the block above inside the note.');
    process.exitCode = 1;
  } else {
    console.log('check-note-blocks: no back-pointer note runs into the block after it');
  }
}
