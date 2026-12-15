/* eslint-disable rotaris/requirement-citations-resolve -- the fixtures' identifiers are made up (REQ-DEMO-…), not citations */
/**
 * Request records: the identifier that needs no allocator, the record's shape, the frozen log's table read back, the
 * generated listing, and the gate (`check-request-log.mjs`) run over a fixture checkout.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createRecord, entryLine, FILE, fileNameOf, ID, isCalendarDate, legacyRows, LIMITS, listing, newId, parseRecord, renderRecord, validateRecord,
} from './request-records.mjs';

const input = {
  id: 'RQ-20261215-7K3M9X',
  title: 'Keep the sidebar open',
  date: '2026-12-15',
  classification: 'covered',
  disposition: 'REQ-SHELL-023; nothing minted',
  request: 'the sidebar should stay open\nwhen a run starts',
};

describe('request identifiers', () => {
  it('is the date and six base32 characters, from the injected bytes', () => {
    const id = newId('2026-12-15', () => Uint8Array.from([0, 1, 31, 32, 255, 10]));
    expect(id).toBe('RQ-20261215-01Z0ZA');
    expect(ID.test(id)).toBe(true);
    expect(FILE.test(fileNameOf(id))).toBe(true);
  });

  it('differs between two draws, and refuses a date that is not on the calendar', () => {
    expect(newId('2026-12-15')).not.toBe(newId('2026-12-15'));
    expect(() => newId('2026-02-30')).toThrow(/calendar/);
    expect(isCalendarDate('2026-12-15')).toBe(true);
  });
});

describe('a record', () => {
  it('renders, reads back and validates', () => {
    const text = renderRecord(input);
    expect(parseRecord(text)).toMatchObject({ ...input, anchor: 'rq-20261215-7k3m9x', request: '> the sidebar should stay open\n> when a run starts' });
    expect(validateRecord(fileNameOf(input.id), text)).toEqual([]);
  });

  it('names what is wrong: a mismatched file, anchor or date, a bad class, a missing directive, an overlong record', () => {
    const text = renderRecord(input);
    expect(validateRecord('rq-20261215-aaaaaa.md', text)).toEqual([expect.stringContaining('is named rq-20261215-aaaaaa.md')]);
    expect(validateRecord(fileNameOf(input.id), text.replace('"rq-20261215-7k3m9x"', '"rq-1"'))).toEqual([expect.stringContaining('anchor')]);
    expect(validateRecord(fileNameOf(input.id), text.replace('2026-12-15\n', '2026-12-14\n'))).toEqual([expect.stringContaining('not the date inside')]);
    expect(validateRecord(fileNameOf(input.id), text.replace('covered', 'maybe'))).toEqual([expect.stringContaining('Classification')]);
    const named = renderRecord({ ...input, disposition: 'PD-DEMO-001' });
    expect(validateRecord(fileNameOf(input.id), named, () => false)).toEqual([expect.stringContaining('PD-DEMO-001')]);
    expect(validateRecord(fileNameOf(input.id), named, () => true)).toEqual([]);
    const long = renderRecord({ ...input, notes: 'x\n'.repeat(LIMITS.lines) });
    expect(validateRecord(fileNameOf(input.id), long)).toEqual([expect.stringContaining('bounded')]);
  });
});

describe('creating a record', () => {
  it('writes one validated file, and refuses an invalid one', () => {
    const root = mkdtempSync(join(tmpdir(), 'request-new-'));
    try {
      mkdirSync(join(root, 'docs', 'product', 'request-records'), { recursive: true });
      const made = createRecord(root, { title: 'T', classification: 'covered', disposition: 'none', request: 'ask', date: '2026-12-15' });
      expect(made.path).toBe(`docs/product/request-records/${fileNameOf(made.id)}`);
      expect(validateRecord(fileNameOf(made.id), readFileSync(join(root, made.path), 'utf8'))).toEqual([]);
      expect(() => createRecord(root, { title: 'T', classification: 'maybe', disposition: 'none', request: 'ask' })).toThrow(/Classification/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const LOG = [
  '| # | Date | The request | Classification | Disposition |',
  '|---|---|---|---|---|',
  '| <a id="r-001"></a>R-001 | 2026-09-12 | "open a workspace" | covered | REQ-SHELL-010 |',
  '| <a id="r-002"></a>R-002 | 2026-09-13 | "a \\| b" | **directive** | [`PD-X-001`](directives/pd-x-001.md#pd-x-001) |',
  '<!-- | <a id="r-003"></a>R-003 | 2026-01-01 | "commented" | covered | none | -->',
].join('\n');

describe('the frozen log, read back', () => {
  it('does not join text around comments into new anchors or words', () => {
    const row = '| <a id="r-001"></a>R-001 | 2026-09-12 | open<!-- note -->workspace | covered | none |';
    expect(legacyRows(row)[0]?.request).toMatch(/^open\s+workspace$/);
    expect(legacyRows(row.replace('r-001', 'r-0<!-- note -->01'))).toEqual([]);
    expect(legacyRows(`<!--\n${row}\n-->\n${row}`)).toHaveLength(1);
  });

  it('reads each row, unescapes a pipe, strips emphasis, ignores a commented row', () => {
    expect(legacyRows(LOG)).toEqual([
      { id: 'R-001', number: 1, date: '2026-09-12', request: '"open a workspace"', classification: 'covered', disposition: 'REQ-SHELL-010' },
      expect.objectContaining({ id: 'R-002', request: '"a | b"', classification: 'directive' }),
    ]);
  });
});

describe('the generated listing', () => {
  const records = [parseRecord(renderRecord(input)), parseRecord(renderRecord({ ...input, id: 'RQ-20261216-AAAAAA', date: '2026-12-16', title: 'Another', classification: 'declined', request: 'make it blue' }))];
  const legacy = legacyRows(LOG);

  it('merges both sources newest first, and filters by source, class, date and words', () => {
    expect(listing({ records, legacy }).entries.map((e) => e.id)).toEqual(['RQ-20261216-AAAAAA', 'RQ-20261215-7K3M9X', 'R-002', 'R-001']);
    expect(listing({ records, legacy, source: 'legacy' }).total).toBe(2);
    expect(listing({ records, legacy, classification: 'declined' }).entries.map((e) => e.id)).toEqual(['RQ-20261216-AAAAAA']);
    expect(listing({ records, legacy, since: '2026-12-16' }).total).toBe(1);
    expect(listing({ records, legacy, words: ['sidebar'] }).entries.map((e) => e.id)).toEqual(['RQ-20261215-7K3M9X']);
    expect(listing({ records, legacy, limit: 1 })).toMatchObject({ total: 4, entries: [expect.anything()] });
  });

  it('prints one line per entry', () => {
    expect(entryLine(listing({ records, legacy, source: 'new' }).entries[1]!)).toMatch(/^RQ-20261215-7K3M9X\s+2026-12-15\s+covered\s+Keep the sidebar open/);
  });
});

describe('check-request-log over a fixture checkout', () => {
  const roots: string[] = [];
  afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

  function fixture(rows: number, records: Record<string, string> = {}, extraDoc = ''): string {
    const root = mkdtempSync(join(tmpdir(), 'request-log-'));
    roots.push(root);
    mkdirSync(join(root, 'docs', 'product', 'directives'), { recursive: true });
    mkdirSync(join(root, 'docs', 'product', 'request-records'), { recursive: true });
    const table = Array.from({ length: rows }, (_, i) => {
      const n = String(i + 1).padStart(3, '0');
      return `| <a id="r-${n}"></a>R-${n} | 2026-09-12 | "x" | covered | none |`;
    }).join('\n');
    writeFileSync(join(root, 'docs', 'product', 'requests.md'), `# Log\n\n## Count\n\n**R-001 to R-${String(rows).padStart(3, '0')}.**\n\n---\n\n${table}\n`);
    writeFileSync(join(root, 'docs', 'product', 'directives', 'pd-x-001.md'), '### PD-X-001\n');
    for (const [name, text] of Object.entries(records)) writeFileSync(join(root, 'docs', 'product', 'request-records', name), text);
    if (extraDoc) writeFileSync(join(root, 'docs', 'note.md'), extraDoc);
    return root;
  }
  const run = (root: string) => spawnSync(process.execPath, [join(import.meta.dirname, 'check-request-log.mjs'), root], { encoding: 'utf8' });
  const record = renderRecord({ ...input, disposition: 'PD-X-001' });

  it('passes a frozen log with a sound record and a link that reaches it', () => {
    const r = run(fixture(160, { [fileNameOf(input.id)]: record }, 'see request-records/rq-20261215-7k3m9x.md'));
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain('1 request record(s)');
  });

  it('refuses a row appended after R-160', () => {
    const r = run(fixture(161));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('frozen at R-160');
  });

  it('refuses an unsound record and a link reaching no record', () => {
    const bad = run(fixture(160, { [fileNameOf(input.id)]: record.replace('covered', 'maybe') }));
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('Classification');
    const dangling = run(fixture(160, {}, 'see request-records/rq-20261215-zzzzzz.md'));
    expect(dangling.status).toBe(1);
    expect(dangling.stderr).toContain('has no record');
  });
});
