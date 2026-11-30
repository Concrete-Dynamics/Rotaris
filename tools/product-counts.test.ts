/**
 * The two product counts are computed from the rows, never typed.
 *
 * `docs/product/directives.md` read "Thirteen" above fourteen entries for the span between one commit and somebody
 * noticing; `docs/product/requests.md` read "Sixteen" above seventeen rows, which is the defect `check-request-log.mjs`
 * was written for. Both were hand-counted, both went stale, and each was repaired by editing the prose — which is the
 * same act that produced the error. This holds the writer that ends the pair: `tools/product-counts.mjs` reads the rows
 * and rewrites the count span alone.
 *
 * What is asserted here is what a hand-edit cannot be trusted with: that the words round-trip, that `--write` changes
 * the count sentence and not one other byte of either document, that a stale count is caught rather than tolerated, and
 * that the count this writer computes is the count the two long-standing gates independently compute.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse, spell } from './number-words.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REQUESTS = join(ROOT, 'docs', 'product', 'requests.md');
const DIRECTIVES = join(ROOT, 'docs', 'product', 'directives.md');
const SCRIPT = join(ROOT, 'tools', 'product-counts.mjs');

const run = (args: string[]): { status: number; out: string } => {
  try {
    return { status: 0, out: execFileSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string };
    return { status: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};

describe('number-words: the one table that spells a count and reads one back', () => {
  it('round-trips every number the two documents can hold', () => {
    for (let n = 0; n <= 999; n += 1) expect(parse(spell(n)), `${n} -> ${spell(n)}`).toBe(n);
  });

  it('spells the forms the documents themselves use', () => {
    // The exact sentences both files carried while they were hand-counted, so a change of voice fails here.
    expect(spell(158)).toBe('One hundred and fifty-eight');
    expect(spell(161)).toBe('One hundred and sixty-one');
    expect(spell(140)).toBe('One hundred and forty');
    expect(spell(17)).toBe('Seventeen');
    expect(spell(0)).toBe('Zero');
  });

  it('reads a count that is not the form this writer emits, so a document is never made un-checkable', () => {
    expect(parse('one hundred and four')).toBe(104);
    expect(parse('Twenty one')).toBe(21);
    expect(parse('161')).toBe(161);
    expect(parse('nonsense')).toBeNull();
  });

  it('refuses a number it has no form for rather than inventing a larger one', () => {
    expect(() => spell(1000)).toThrow(RangeError);
    expect(() => spell(-1)).toThrow(RangeError);
    expect(() => spell(1.5)).toThrow(RangeError);
  });
});

describe('product-counts: the counts are read off the rows', () => {
  it('reports both documents as their rows have them', () => {
    const { status, out } = run(['--check']);
    expect(status).toBe(0);
    expect(out).toMatch(/docs\/product\/requests\.md \d+ \(R-001 to R-\d{3}\)/);
    expect(out).toMatch(/docs\/product\/directives\.md \d+/);
  });

  it('agrees with the two gates that read the same documents independently', () => {
    // `check-request-log.mjs` and `check-directive-register.mjs` parse the documents their own way. This writer must
    // land on the same numbers, or one of the three is wrong about a count the record treats as settled.
    const counted = run(['--check']).out;
    const log = execFileSync(process.execPath, [join(ROOT, 'tools', 'check-request-log.mjs')], { encoding: 'utf8' });
    const register = execFileSync(process.execPath, [join(ROOT, 'tools', 'check-directive-register.mjs')], { encoding: 'utf8' });
    const rows = Number(/docs\/product\/requests\.md (\d+)/.exec(counted)?.[1]);
    const entries = Number(/docs\/product\/directives\.md (\d+)/.exec(counted)?.[1]);
    expect(log).toContain(`${rows} rows, R-001 to R-${String(rows).padStart(3, '0')}`);
    expect(register).toContain(`${entries} entries`);
  });

  it('refuses any invocation that is neither --check nor --write', () => {
    expect(run([]).status).toBe(2);
    expect(run(['--check', '--write']).status).toBe(2);
  });
});

describe('product-counts: --write repairs the count sentence and nothing else', () => {
  /** Both documents, as they stand, so a test can corrupt one and be sure of what it put back. */
  const originals = () => ({ requests: readFileSync(REQUESTS, 'utf8'), directives: readFileSync(DIRECTIVES, 'utf8') });

  it('is a no-op on a document whose count is already right', () => {
    const before = originals();
    run(['--write']);
    expect(readFileSync(REQUESTS, 'utf8')).toBe(before.requests);
    expect(readFileSync(DIRECTIVES, 'utf8')).toBe(before.directives);
  });

  it('restores a stale count byte-for-byte, and the file is otherwise untouched', () => {
    const before = originals();
    try {
      // The two counts as they actually read when they were found stale: "Thirteen" above fourteen entries, and
      // "Sixteen" above seventeen rows.
      writeFileSync(REQUESTS, before.requests.replace(/\*\*[A-Za-z][A-Za-z -]* requests, R-001 to R-\d{3}\.\*\*/, '**Sixteen requests, R-001 to R-016.**'));
      writeFileSync(DIRECTIVES, before.directives.replace(/\*\*[A-Za-z][A-Za-z -]*\.\*\*/, '**Thirteen.**'));

      const caught = run(['--check']);
      expect(caught.status).toBe(1);
      expect(caught.out).toContain('Sixteen requests');
      expect(caught.out).toContain('Thirteen');

      expect(run(['--write']).status).toBe(0);
      // Byte-for-byte, both of them: the count sentence is the only thing the writer is entitled to change.
      expect(readFileSync(REQUESTS, 'utf8')).toBe(before.requests);
      expect(readFileSync(DIRECTIVES, 'utf8')).toBe(before.directives);
    } finally {
      writeFileSync(REQUESTS, before.requests);
      writeFileSync(DIRECTIVES, before.directives);
    }
  });

  it('moves both the words and the range when a row is appended', () => {
    const before = originals();
    try {
      const [last] = /R-(\d{3})\.\*\*/.exec(before.requests)![0].match(/\d+/)!;
      const next = Number(last) + 1;
      const padded = String(next).padStart(3, '0');
      // A real identifier stands in the citation cell: a scratch row citing one the corpus does not define fails the
      // citation rule this repository's eslint runs (`rotaris/requirement-citations-resolve`), which is how this test's
      // first draft broke `pnpm lint`.
      writeFileSync(REQUESTS, `${before.requests}| <a id="r-${padded}"></a>R-${padded} | 2026-11-30 | "a scratch row" | covered | REQ-CONFIG-015 |\n`);
      expect(run(['--check']).status).toBe(1);
      expect(run(['--write']).status).toBe(0);
      const written = readFileSync(REQUESTS, 'utf8');
      // The sentence states one claim: the words and the range are written together and must agree.
      expect(written).toContain(`**${spell(next)} requests, R-001 to R-${padded}.**`);
      expect(parse(spell(next))).toBe(next);
    } finally {
      writeFileSync(REQUESTS, before.requests);
      writeFileSync(DIRECTIVES, before.directives);
    }
  });

  it('counts the register\'s entries in their own files, not in the index alone', () => {
    // Since 2026-10-26 an entry is its own file under `docs/product/directives/`. A writer that read the index alone
    // would find zero entries and write "**Zero.**" over a register of 161 — the bug this file's first --check found.
    // The index still carries the `### PD-CHAT-001` template block at its foot, so the two must be told apart the way
    // the register's own gate tells them apart: an HTML comment renders nothing and holds no entry.
    const index = readFileSync(DIRECTIVES, 'utf8');
    const live = index.replace(/<!--[\s\S]*?-->/g, '');
    expect(live).not.toMatch(/^###\s+PD-/m);
    expect(index).toMatch(/^###\s+PD-/m);
    expect(run(['--check']).out).not.toContain('directives.md 0');
  });
});
