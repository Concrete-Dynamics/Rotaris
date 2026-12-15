// @ts-check
// New request records: one bounded file per request under `docs/product/request-records/`, named by an identifier
// that needs no allocator.
//
// Why. `docs/product/requests.md` is one table with contiguous `R-NNN` numbers, and contiguous numbers need a
// serialised writer: two worktrees took `R-016`, then `R-018`, then `R-152` and `R-155`. The log is frozen at R-160
// (`tools/check-request-log.mjs`, `FROZEN_THROUGH`) and keeps every anchor; nothing in it is rewritten or renumbered.
//
// The identifier. `RQ-<YYYYMMDD>-<six Crockford base32 characters>`, e.g. `RQ-20261215-7K3M9X`. The date is the
// day the request was made; the suffix is random (30 bits), so two worktrees on one day collide with a chance of
// about one in a billion per pair, and a collision is also a file-name collision: it fails the rebase of the second
// landing as an add/add conflict instead of landing beside the first. The prefix is `RQ-` and never `R-`, so no
// reader of `R-NNN` (the log's anchors, prose pointers) mistakes a new identifier for a legacy one.
//
// The listing is generated, never written: `pnpm requests list` reads this directory and the frozen table. No
// index file exists to go stale or to conflict.
//

import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Where the records live, relative to the repository root. */
export const RECORD_DIR = 'docs/product/request-records';

/** The legacy log is frozen at this number: rows R-001 to R-160, anchors kept, nothing appended. */
export const FROZEN_THROUGH = 160;

/** The classifications `docs/product/README.md` names, and the two refusals the legacy rows also used. */
export const CLASSES = Object.freeze(['covered', 'question', 'escalation', 'defect', 'directive', 'declined', 'deferred']);

/** A record is bounded: a request is a sentence or a paragraph, and the rest is the directive or the question. */
export const LIMITS = Object.freeze({ bytes: 6 * 1024, lines: 60, title: 140 });

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** `RQ-20261215-7K3M9X`, upper case as printed. */
export const ID = /^RQ-(\d{4})(\d{2})(\d{2})-([0-9A-HJKMNP-TV-Z]{6})$/;
/** The record's file name, lower case as the directives' are. */
export const FILE = /^rq-\d{8}-[0-9a-hjkmnp-tv-z]{6}\.md$/;

/** @param {string} date `YYYY-MM-DD` */
export function isCalendarDate(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (m === null) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === date;
}

/**
 * A fresh identifier for a request made on `date`.
 * @param {string} date `YYYY-MM-DD`
 * @param {(n: number) => Uint8Array} [random] injectable for tests
 */
export function newId(date, random = (n) => randomBytes(n)) {
  if (!isCalendarDate(date)) throw new Error(`not a calendar date: ${date}`);
  const bytes = random(6);
  let suffix = '';
  for (const b of bytes) suffix += ALPHABET[b & 31];
  return `RQ-${date.replaceAll('-', '')}-${suffix}`;
}

/** @param {string} id `RQ-…` */
export const fileNameOf = (id) => `${id.toLowerCase()}.md`;

/**
 * The record's text.
 * @param {{ id: string, title: string, date: string, classification: string, disposition: string, request: string, notes?: string | undefined }} r
 */
export function renderRecord(r) {
  const quote = r.request.trim().split('\n').map((line) => `> ${line}`.trimEnd()).join('\n');
  const notes = r.notes?.trim() ? `\n## Notes\n\n${r.notes.trim()}\n` : '';
  return [
    `<a id="${r.id.toLowerCase()}"></a>`,
    '',
    `# ${r.id} — ${r.title.trim()}`,
    '',
    `- **Date:** ${r.date}`,
    `- **Classification:** ${r.classification}`,
    `- **Disposition:** ${r.disposition.trim()}`,
    '',
    '## The request',
    '',
    quote,
    notes,
  ].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/**
 * One record read back. Fields a malformed record lacks are empty strings; `validateRecord` says what is wrong.
 * @param {string} text
 */
export function parseRecord(text) {
  const field = (/** @type {string} */ name) => new RegExp(`^- \\*\\*${name}:\\*\\*[ \\t]*(.*)$`, 'm').exec(text)?.[1]?.trim() ?? '';
  const heading = /^#\s+(RQ-[0-9A-Z-]+)\s+—\s+(.*)$/m.exec(text);
  return {
    anchor: /^<a id="([^"]+)"><\/a>/m.exec(text)?.[1] ?? '',
    id: heading?.[1] ?? '',
    title: heading?.[2]?.trim() ?? '',
    date: field('Date'),
    classification: field('Classification'),
    disposition: field('Disposition'),
    request: /^## The request[ \t]*\n([\s\S]*?)(?:^## |(?![\s\S]))/m.exec(text)?.[1]?.trim() ?? '',
  };
}

/**
 * What is wrong with one record. Empty when it is sound.
 * @param {string} fileName the file's base name
 * @param {string} text
 * @param {(pd: string) => boolean} [directiveExists] whether `PD-…` has an entry; omitted skips that check
 * @returns {string[]}
 */
export function validateRecord(fileName, text, directiveExists) {
  /** @type {string[]} */
  const problems = [];
  const r = parseRecord(text);
  const idMatch = ID.exec(r.id);
  if (!FILE.test(fileName)) problems.push(`the file name is not rq-<yyyymmdd>-<six base32 characters>.md`);
  if (idMatch === null) problems.push(`the heading prints no identifier of the form RQ-YYYYMMDD-XXXXXX ("${r.id}")`);
  else {
    if (fileNameOf(r.id) !== fileName) problems.push(`the heading prints ${r.id} and the file is named ${fileName}`);
    if (!isCalendarDate(r.date)) problems.push(`the Date field is not a calendar date ("${r.date}")`);
    else if (r.date.replaceAll('-', '') !== `${idMatch[1]}${idMatch[2]}${idMatch[3]}`) {
      problems.push(`the Date field (${r.date}) is not the date inside the identifier`);
    }
  }
  if (r.anchor !== r.id.toLowerCase()) problems.push(`the anchor says "${r.anchor}", not "${r.id.toLowerCase()}"; a link to one would miss the other`);
  if (r.title === '' || r.title.length > LIMITS.title) problems.push(`the title is empty or over ${LIMITS.title} characters`);
  if (!CLASSES.includes(r.classification)) problems.push(`Classification "${r.classification}" is none of ${CLASSES.join(', ')}`);
  if (r.disposition === '') problems.push('the Disposition field is empty');
  if (r.request === '') problems.push('the "## The request" section is empty');
  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  if (Buffer.byteLength(text) > LIMITS.bytes || lines > LIMITS.lines) {
    problems.push(`a record is bounded to ${LIMITS.lines} lines and ${LIMITS.bytes} bytes; the detail belongs in the directive, the question or the requirement it led to`);
  }
  if (directiveExists !== undefined) {
    for (const pd of new Set(r.disposition.match(/\bPD-[A-Z]+-\d{3}\b/g) ?? [])) {
      if (!directiveExists(pd)) problems.push(`the Disposition names ${pd}, which has no entry in docs/product/directives/`);
    }
  }
  return problems;
}

/**
 * The record files of a checkout, sorted by name (so by date, then suffix). Empty where the folder is absent.
 * @param {string} root
 * @returns {string[]} base names of every Markdown file except the folder's README
 */
export function recordFiles(root) {
  const dir = join(root, RECORD_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
}

/** @param {string} root @param {string} fileName */
export const readRecord = (root, fileName) => readFileSync(join(root, RECORD_DIR, fileName), 'utf8');

/** Mask example rows without joining adjacent Markdown tokens or changing line numbers.
 * @param {string} text
 */
export const uncommented = (text) =>
  text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));

/**
 * The frozen log's rows, read from the table.
 * @param {string} text the text of `docs/product/requests.md`
 * @returns {Array<{ id: string, number: number, date: string, request: string, classification: string, disposition: string }>}
 */
export function legacyRows(text) {
  const rows = [];
  for (const line of uncommented(text).split('\n')) {
    const m = /^\|\s*<a id="r-(\d+)"><\/a>\s*R-\d+\s*\|(.*)$/.exec(line);
    if (m === null) continue;
    const cells = (m[2] ?? '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
    rows.push({
      id: `R-${m[1]}`,
      number: Number(m[1]),
      date: cells[0] ?? '',
      request: cells[1] ?? '',
      classification: (cells[2] ?? '').replace(/\*/g, '').trim(),
      disposition: cells[3] ?? '',
    });
  }
  return rows;
}

/**
 * One listing line per request, from both sources, newest first.
 * @typedef {{ id: string, date: string, classification: string, text: string, source: 'record' | 'legacy' }} Entry
 * @param {{ records: Array<ReturnType<typeof parseRecord>>, legacy: ReturnType<typeof legacyRows>,
 *   source?: 'new' | 'legacy' | 'all', classification?: string | undefined, since?: string | undefined, words?: string[], limit?: number }} input
 * @returns {{ entries: Entry[], total: number }}
 */
export function listing({ records, legacy, source = 'all', classification, since, words = [], limit = 25 }) {
  /** @type {Entry[]} */
  const all = [];
  if (source !== 'legacy') for (const r of records) all.push({ id: r.id, date: r.date, classification: r.classification, text: `${r.title} ${r.request}`, source: 'record' });
  if (source !== 'new') for (const r of legacy) all.push({ id: r.id, date: r.date, classification: r.classification, text: r.request, source: 'legacy' });
  const wanted = words.map((w) => w.toLowerCase());
  const kept = all.filter((e) =>
    (classification === undefined || e.classification === classification) &&
    (since === undefined || e.date >= since) &&
    wanted.every((w) => `${e.id} ${e.text}`.toLowerCase().includes(w)));
  kept.sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));
  return { entries: kept.slice(0, limit), total: kept.length };
}

/** @param {Entry} e */
export function entryLine(e) {
  const summary = e.text.replace(/\s+/g, ' ').trim();
  return `${e.id.padEnd(18)} ${e.date}  ${e.classification.padEnd(10)} ${summary.length > 100 ? `${summary.slice(0, 99)}…` : summary}`;
}


/**
 * Writes a new record, never over another, and returns its identifier and repository-relative path.
 * @param {string} root
 * @param {{ title: string, classification: string, disposition: string, request: string, date?: string | undefined, notes?: string | undefined }} fields
 * @param {(n: number) => Uint8Array} [random] injectable for tests
 */
export function createRecord(root, fields, random) {
  const date = fields.date ?? new Date().toISOString().slice(0, 10);
  const id = newId(date, random);
  const text = renderRecord({ ...fields, id, date });
  const problems = validateRecord(fileNameOf(id), text);
  if (problems.length > 0) throw new Error(problems.join('; '));
  writeFileSync(join(root, RECORD_DIR, fileNameOf(id)), text, { flag: 'wx' });
  return { id, path: `${RECORD_DIR}/${fileNameOf(id)}` };
}

/** Every record of a checkout, parsed. @param {string} root */
export const readRecords = (root) => recordFiles(root).map((f) => parseRecord(readRecord(root, f)));

/** The frozen log's rows. @param {string} root */
export const readLegacyRows = (root) => legacyRows(readFileSync(join(root, 'docs', 'product', 'requests.md'), 'utf8'));