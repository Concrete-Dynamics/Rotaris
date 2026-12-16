import { describe, expect, it } from 'vitest';
import { createLineFramer } from './line-framer.js';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

function framer(maxBytes = 64): { push: (s: string | Uint8Array) => void; lines: string[]; oversize: number[]; end: () => void } {
  const lines: string[] = [];
  const oversize: number[] = [];
  const f = createLineFramer({ maxBytes, onLine: (l) => lines.push(l), onOversize: (n) => oversize.push(n) });
  return { push: (s) => f.push(typeof s === 'string' ? bytes(s) : s), lines, oversize, end: () => f.end() };
}

/** PD-MCP-006 / ADR-0069 point 14: newline-delimited frames, each bounded, read without buffering past the bound. */
describe('createLineFramer', () => {
  it('splits on LF and drops a CR before it', () => {
    const f = framer();
    f.push('{"a":1}\n{"b":2}\r\n');
    expect(f.lines).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('carries a line across chunks, including a multi-byte character split between them', () => {
    const f = framer();
    const all = bytes('{"t":"Grüße ✓"}\n');
    for (let i = 0; i < all.length; i += 3) f.push(all.subarray(i, i + 3));
    expect(f.lines).toEqual(['{"t":"Grüße ✓"}']);
  });

  it('skips an empty line (Electron writes a lone CRLF on some platforms)', () => {
    const f = framer();
    f.push('\r\n\n{"x":1}\n');
    expect(f.lines).toEqual(['{"x":1}']);
  });

  it('reports a line longer than the bound once, discards it to its newline, and reads the next line', () => {
    const f = framer(16);
    f.push('x'.repeat(10));
    f.push('y'.repeat(10));
    f.push('z'.repeat(10) + '\n{"ok":1}\n');
    expect(f.oversize).toEqual([17]);
    expect(f.lines).toEqual(['{"ok":1}']);
  });

  it('accepts a line of exactly the bound', () => {
    const f = framer(8);
    f.push('12345678\n');
    expect(f.lines).toEqual(['12345678']);
    expect(f.oversize).toEqual([]);
  });

  it('delivers an unterminated last line at the end of the stream, and drops an oversize one', () => {
    const f = framer(8);
    f.push('{"z":0}');
    f.end();
    expect(f.lines).toEqual(['{"z":0}']);
    const g = framer(4);
    g.push('123456');
    g.end();
    expect(g.lines).toEqual([]);
    expect(g.oversize).toEqual([5]);
  });

  it('never holds more than the bound for one line', () => {
    const lines: string[] = [];
    const f = createLineFramer({ maxBytes: 32, onLine: (l) => lines.push(l), onOversize: () => undefined });
    for (let i = 0; i < 1000; i += 1) f.push(bytes('a'.repeat(100)));
    expect(f.pendingBytes()).toBeLessThanOrEqual(33);
    f.push(bytes('\nok\n'));
    expect(lines).toEqual(['ok']);
  });
});
