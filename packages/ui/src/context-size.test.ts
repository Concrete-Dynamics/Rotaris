import { describe, expect, it } from 'vitest';
import { contextSizeChip } from './context-size.js';
import { applyChange, isDirty, liveStateOf, pendingFrom, savePayload } from './settings/config-state.js';
import { configSnapshot } from './settings/config-snapshot.test-support.js';

describe('PD-MONITOR-014 clauses 3 and 4 — the composer\u2019s context size chip', () => {
  it('follows the default, naming the size it comes to on this model', () => {
    const chip = contextSizeChip({ max: 200_000, size: 200_000 }, null);
    expect(chip.value).toBe('default');
    expect(chip.labels['default']).toBe('Default \u00b7 200k');
    expect(chip.options).toEqual(['default', '32000', '64000', '128000', '200000']);
    expect(chip.hints['200000']).toBe('The most this model takes.');
  });
  it('shows a choice above the model\u2019s maximum as that maximum', () => {
    expect(contextSizeChip({ max: 200_000, size: 200_000 }, 1_000_000).value).toBe('200000');
  });
  it('offers every step for a model whose maximum is unknown, and the configured size as its default', () => {
    const chip = contextSizeChip(undefined, 600_000, 400_000);
    expect(chip.value).toBe('600000');
    expect(chip.labels['default']).toBe('Default \u00b7 400k');
    expect(chip.options.at(-1)).toBe('2000000');
  });
});

describe('PD-MONITOR-014 clause 1 — the default in Settings', () => {
  it('is pending until saved, saved alone, and carried to the next run while unsaved', () => {
    const saved = pendingFrom({ ...configSnapshot(), contextSize: { size: 265_000, origin: 'default' } });
    const pending = applyChange(saved, { kind: 'contextSize', value: 400_000 });
    expect(isDirty(saved, pending)).toBe(true);
    expect(savePayload(saved, pending)).toEqual({ contextSize: 400_000 });
    expect(liveStateOf({ saved, pending })).toMatchObject({ contextSize: 400_000 });
    expect(applyChange(saved, { kind: 'contextSize', value: 265_000 })).toBe(saved);
  });
});
