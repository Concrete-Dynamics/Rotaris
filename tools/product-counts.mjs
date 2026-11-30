#!/usr/bin/env node
/**
 * Writes the two product documents' counts from the rows themselves.
 *
 *   node tools/product-counts.mjs --write     # `pnpm counts:write`
 *   node tools/product-counts.mjs --check     # what `pnpm lint` runs
 *
 * `docs/product/directives.md` declares its total in words and `docs/product/requests.md` declares its range the
 * same way. Both were typed by hand, and both went stale: the register read "Thirteen" above fourteen entries, and
 * the request log read "Sixteen" above seventeen rows — the second is the defect `check-request-log.mjs` was written
 * for. The two gates that read those sentences can only catch a count that has already drifted; neither can write it.
 * This is the writer. It reads the rows, and rewrites **the count span alone**.
 *
 * It is not a renderer. Both documents are hand-written and stay that way (`docs/product/README.md`: the register's
 * count "stays written in words — that is the register's voice"). Every word of both files other than the count is
 * left byte-for-byte as it stands, which is why this replaces a span in place rather than printing a file, and why
 * `--check` can name the one line that differs.
 *
 * Since this runs in `pnpm lint`, a landed row that forgets its count fails the gate that lands it rather than
 * sitting wrong until somebody notices — which is what happened to both documents, twice each.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spell } from './number-words.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const requestsPath = join(root, 'docs', 'product', 'requests.md');
const directivesPath = join(root, 'docs', 'product', 'directives.md');

/**
 * An HTML comment does not render, so a row inside one is not a row. Both documents end with a commented shape block
 * carrying real-looking identifiers — the register's `PD-CHAT-001`, the log's three `R-001..R-003` examples — and the
 * two gates strip comments before counting for exactly that reason. This counts the same way they do, so the number it
 * writes is the number they read.
 * @param {string} text
 */
const uncommented = (text) =>
  text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));

/** The request log's row shape, as `tools/check-request-log.mjs` reads it. */
const REQUEST_ROW = /^\|\s*<a id="r-(\d+)"><\/a>\s*R-(\d+)\s*\|/gm;
/** The register's entry shape, as `tools/check-directive-register.mjs` reads it. */
const DIRECTIVE_ENTRY = /^<a id="pd-([a-z]+)-(\d+)"><\/a>\s*\n\s*\n###\s+PD-([A-Z]+)-(\d+)\s/gm;

/** @param {string} text @param {RegExp} pattern */
const countOf = (text, pattern) => [...uncommented(text).matchAll(pattern)].length;
/** @param {string} path @param {RegExp} pattern */
const countIn = (path, pattern) => countOf(readFileSync(path, 'utf8'), pattern);

/**
 * The register's count span. It is the bolded number word ending in a full stop that opens the `## Count` section, and
 * it is anchored to that section so a bolded phrase elsewhere in the register is never mistaken for it.
 * @param {string} text
 */
const DIRECTIVE_COUNT = /(^##\s+Count\s*$[\s\S]*?)\*\*([A-Za-z][A-Za-z -]*|\d+)\.\*\*/m;

/**
 * The log's count span, which carries the range as well because the log's own gate reads the digits out of it
 * (`check-request-log.mjs` §4). Words and range are written together so the one sentence states one claim.
 * @param {string} text
 */
const REQUEST_COUNT = /(^##\s+Count\s*$[\s\S]*?)\*\*([A-Za-z][A-Za-z -]*|\d+)\s+requests,\s*R-(\d+)\s+to\s+R-(\d+)\.\*\*/m;

const pad = (/** @type {number} */ n) => String(n).padStart(3, '0');

/**
 * The register's entries, read the way its own gate reads them: the index is the count's home and the `## Count`
 * section, and since 2026-10-26 each entry is its own file under `docs/product/directives/` (`tools/record-parts.mjs`).
 * Reading the index alone finds zero entries and writes "**Zero.**" over a register of 161 — which is what the first
 * `--check` of this writer reported, and why it reads the parts too.
 */
function directiveEntries() {
  const partsDir = directivesPath.replace(/\.md$/, '');
  /** @type {string[]} */
  const parts = existsSync(partsDir) && statSync(partsDir).isDirectory()
    ? readdirSync(partsDir).filter((name) => name.endsWith('.md')).sort().map((name) => join(partsDir, name))
    : [];
  return [directivesPath, ...parts].reduce((n, path) => n + countIn(path, DIRECTIVE_ENTRY), 0);
}

/**
 * The two documents as they should stand, and what the rows actually hold. Returned rather than written so that
 * `--check` and `--write` read the same string and cannot disagree.
 */
export function render() {
  const requests = readFileSync(requestsPath, 'utf8');
  const directives = readFileSync(directivesPath, 'utf8');

  // The highest identifier, read off the rows rather than computed from their count: the log's gate enforces that
  // the two agree, and this writer must not be the place that assumes it. `R-001 to R-140` states the range a reader
  // checks by eye, so it is the range that is written and not a number derived from a length.
  const identities = [...uncommented(requests).matchAll(REQUEST_ROW)].map((m) => Number.parseInt(m[1] ?? '', 10));
  const rows = identities.length;
  const highest = identities.length === 0 ? 0 : Math.max(...identities);
  const entries = directiveEntries();

  const requestSpan = REQUEST_COUNT.exec(requests);
  const directiveSpan = DIRECTIVE_COUNT.exec(directives);
  if (requestSpan === null) throw new Error('docs/product/requests.md: no `## Count` section stating `**<words> requests, R-001 to R-NNN.**`');
  if (directiveSpan === null) throw new Error('docs/product/directives.md: no `## Count` section stating `**<words>.**`');

  const requestCount = `**${spell(rows)} requests, R-001 to R-${pad(highest)}.**`;
  const directiveCount = `**${spell(entries)}.**`;

  return [
    {
      path: requestsPath,
      name: 'docs/product/requests.md',
      rows,
      range: `R-001 to R-${pad(highest)}`,
      text: requests.slice(0, requestSpan.index) + requestSpan[1] + requestCount + requests.slice(requestSpan.index + requestSpan[0].length),
      // What the sentence said before, for `--check` to name.
      was: requestSpan[0].slice((requestSpan[1] ?? '').length),
    },
    {
      path: directivesPath,
      name: 'docs/product/directives.md',
      rows: entries,
      range: null,
      text: directives.slice(0, directiveSpan.index) + directiveSpan[1] + directiveCount + directives.slice(directiveSpan.index + directiveSpan[0].length),
      was: directiveSpan[0].slice((directiveSpan[1] ?? '').length),
    },
  ];
}

const main = () => {
  const check = process.argv.includes('--check');
  const write = process.argv.includes('--write');
  if (check === write) {
    console.error('product-counts: pass exactly one of --check (what `pnpm lint` runs) or --write (`pnpm counts:write`).');
    process.exit(2);
  }

  const rendered = render();
  if (write) {
    for (const file of rendered) {
      const before = readFileSync(file.path, 'utf8');
      if (before !== file.text) writeFileSync(file.path, file.text);
    }
  }

  const stale = rendered.filter((file) => readFileSync(file.path, 'utf8') !== file.text);
  if (stale.length > 0) {
    console.error(`product-counts: ${stale.length} product document(s) state a count their rows do not:`);
    for (const file of stale) {
      console.error(`  - ${file.name}: ${file.was} — the rows hold ${file.rows}${file.range === null ? '' : ` (${file.range})`}`);
    }
    console.error('');
    console.error('The count is computed from the rows that are there, never typed: `pnpm counts:write` rewrites the');
    console.error('one count sentence in each document and nothing else. A commit that adds a row runs it in the same');
    console.error('commit — this gate exists because both documents were hand-counted and both went stale.');
    process.exit(1);
  }

  console.log(
    `product-counts: ${rendered.map((f) => `${f.name} ${f.rows}${f.range === null ? '' : ` (${f.range})`}`).join(', ')} — both as their rows have them`,
  );
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
