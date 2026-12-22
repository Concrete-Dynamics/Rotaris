import { describe, expect, it } from 'vitest';
import { instructionFileStates } from './instruction-files.js';

/**
 * PD-CONFIG-017 revision 2 §1: what the settings make of each instruction file, the one rule the loader's injection set
 * and Settings › Instructions both read (OQ-64's suppression over the ENABLED set, under REQ-WORKSPACE-048's master switch).
 */
const files = [
  { id: 'workspace:AGENTS.md', name: 'AGENTS.md' },
  { id: 'workspace:AGENTS.override.md', name: 'AGENTS.override.md' },
  { id: 'workspace:CLAUDE.md', name: 'CLAUDE.md' },
  { id: 'global:AGENTS.md', name: 'AGENTS.md' },
];

describe('instructionFileStates (PD-CONFIG-017 r2 §1, OQ-64)', () => {
  it('an enabled override suppresses its base', () => {
    expect(instructionFileStates(files, {}, true)).toEqual({
      'workspace:AGENTS.md': { kind: 'replaced', by: 'AGENTS.override.md' },
      'workspace:AGENTS.override.md': { kind: 'used' },
      'workspace:CLAUDE.md': { kind: 'used' },
      'global:AGENTS.md': { kind: 'used' },
    });
  });

  it('master off → not-used', () => {
    const states = instructionFileStates(files, { 'workspace:AGENTS.md': 'on', 'global:AGENTS.md': 'off' }, false);
    for (const file of files) expect(states[file.id]).toEqual({ kind: 'not-used' });
  });

  it('an off override does not suppress', () => {
    const states = instructionFileStates(files, { 'workspace:AGENTS.override.md': 'off' }, true);
    expect(states['workspace:AGENTS.md']).toEqual({ kind: 'used' });
    expect(states['workspace:AGENTS.override.md']).toEqual({ kind: 'off' });
  });

  it('a base switched off stays off under an enabled override, and an override reaches only its own scope', () => {
    const states = instructionFileStates(files, { 'workspace:AGENTS.md': 'off' }, true);
    expect(states['workspace:AGENTS.md']).toEqual({ kind: 'off' });
    expect(states['global:AGENTS.md']).toEqual({ kind: 'used' });
  });
});
