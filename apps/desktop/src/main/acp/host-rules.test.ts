import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readHostRules } from './host-rules.js';

it('PD-MCP-006 revision 2: reads only explicit, bounded UTF-8 rules and fails closed on bad input', () => {
  expect(readHostRules([])).toBeUndefined();
  expect(() => readHostRules(['--rules-file', 'relative.md'])).toThrow(/absolute/);
  const dir = mkdtempSync(join(tmpdir(), 'acp-rules-'));
  const path = join(dir, 'host.md');
  const load = () => readHostRules(['--rules-file', path]);
  try {
    expect(load).toThrow();
    for (const invalid of [' ', 'abc\0', Buffer.from([255]), 'x'.repeat(65537)]) {
      writeFileSync(path, invalid);
      expect(load).toThrow();
    }
    writeFileSync(path, '  Test ✓\n');
    expect(load()).toBe('Test ✓');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
