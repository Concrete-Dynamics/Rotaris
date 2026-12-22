import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * PD-NOTIFY-002 clause 13: a routine success with no action, done in the window it is reported in, is an acknowledgement
 * alone. The rule is over the commands' own sources, so a new command that files one in the bell fails here and names itself.
 */
const files = readdirSync(import.meta.dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.test-support.ts'));
const calls = files.flatMap((file) => readFileSync(join(import.meta.dirname, file), 'utf8').split('\n')
  .filter((line) => /raiseNotice\('success'/.test(line)).map((line) => ({ file, line: line.trim() })));

describe('a routine success is no notice (PD-NOTIFY-002 clause 13)', () => {
  it('leaves two successes in the bell: one offers Undo, one names the checkpoint that undoes it (REQ-LIBRARY-171)', () => {
    expect(calls.map((c) => /`([^`$]+)/.exec(c.line)?.[1]?.trim())).toEqual(['Rolled back improvement', 'Proposal marked']);
    expect(calls[1]?.line).toContain("label: 'Undo'");
  });

  it.each([
    ['session.ts', 'Loaded session'], ['workspace.ts', 'Backed up'], ['improvements.ts', 'Proposal updated.'], ['improvements.ts', 'Proposal deleted.'],
    ['improvements.ts', 'Proposal returned to'], ['improvements.ts', 'Exported'], ['improvements.ts', 'Applied approved gate proposals'],
  ])('%s says "%s" as an acknowledgement', (file, words) => {
    const source = readFileSync(join(import.meta.dirname, file), 'utf8');
    expect(source).toMatch(new RegExp(`raiseTransient\\(w, 'ok', ['\`]${words.replace(/[.]/g, '\\.')}`));
  });
});
