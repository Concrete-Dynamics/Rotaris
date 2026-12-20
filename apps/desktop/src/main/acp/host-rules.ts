import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const MAX_RULE_BYTES = 64 * 1024;

/** PD-MCP-006 revision 2. Only the launcher supplies a path. Never resolve a file relative to an agent's cwd. */
export function readHostRules(args: readonly string[]): string | undefined {
  if (args.length === 0) return undefined;
  const path = args[1];
  if (args.length !== 2 || args[0] !== '--rules-file' || !path || !isAbsolute(path)) {
    throw new Error('Expected --rules-file followed by an absolute path');
  }
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) throw new Error('Host rules must be a regular file');
    const buffer = Buffer.alloc(MAX_RULE_BYTES + 1);
    let used = 0;
    while (used < buffer.length) {
      const n = readSync(fd, buffer, used, buffer.length - used, null);
      if (n === 0) break;
      used += n;
    }
    if (used > MAX_RULE_BYTES) throw new Error('Host rules exceed 64 KiB');
    const rules = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used)).trim();
    if (!rules || rules.includes('\0')) throw new Error('Host rules must be nonempty UTF-8 text without NUL');
    return rules;
  } finally {
    closeSync(fd);
  }
}
