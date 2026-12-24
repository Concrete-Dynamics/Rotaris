import { describe, expect, it } from 'vitest';
import { CONTEXT_SIZE_STEPS, contextSizeChoices, contextSizeInForce, contextSizeLabel, isContextSize } from './context-size.js';

describe('PD-MONITOR-014 — the context size', () => {
  it('clause 2: a session\u2019s own size is held to what the model takes; with none the configured size stands', () => {
    expect(contextSizeInForce({ max: 1_000_000, size: 265_000 }, null)).toBe(265_000);
    expect(contextSizeInForce({ max: 1_000_000, size: 265_000 }, 600_000)).toBe(600_000);
    expect(contextSizeInForce({ max: 200_000, size: 200_000 }, 600_000)).toBe(200_000);
    expect(contextSizeInForce({ max: null, size: 265_000 }, 600_000)).toBe(600_000);
  });

  it('clause 4: offers the steps below the model\u2019s maximum and that maximum, every step where it is unknown, and a size in force that is neither', () => {
    expect(contextSizeChoices(200_000)).toEqual([32_000, 64_000, 128_000, 200_000]);
    expect(contextSizeChoices(1_048_576).slice(-2)).toEqual([1_000_000, 1_048_576]);
    expect(contextSizeChoices(null)).toEqual([...CONTEXT_SIZE_STEPS]);
    expect(contextSizeChoices(200_000, 90_000)).toEqual([32_000, 64_000, 90_000, 128_000, 200_000]);
    // A model too small to be a context size offers no maximum the control would refuse.
    expect(contextSizeChoices(4_096)).toEqual([]);
  });

  it('accepts whole numbers of tokens in range, and writes them short', () => {
    expect([8_000, 265_000, 10_000_000].every(isContextSize)).toBe(true);
    expect([7_999, 1.5, Number.NaN, '64000', null, 10_000_001].some(isContextSize)).toBe(false);
    expect([500, 32_000, 131_072, 999_999, 1_000_000, 1_048_576, 2_000_000].map(contextSizeLabel)).toEqual(['500', '32k', '131k', '1M', '1M', '1.05M', '2M']);
  });
});
