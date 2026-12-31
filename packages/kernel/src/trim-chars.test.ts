import { describe, expect, it } from 'vitest';
import { trimChars, trimEndChars } from './trim-chars.js';

describe('trimEndChars and trimChars: what the anchored expressions they replace answered', () => {
  const samples = ['', '-', '---', 'a', '-a-', '--a--b--', '.-a.b-.', 'a/b//', 'C:\\ws\\/', '/', '//a//b'];
  it('trims the end, and both ends, and nothing between', () => {
    for (const s of samples) {
      expect(trimEndChars(s, '\\/')).toBe(s.replace(/[\\/]+$/, ''));
      expect(trimChars(s, '-')).toBe(s.replace(/^-+|-+$/g, ''));
      expect(trimChars(s, '-.')).toBe(s.replace(/^[-.]+|[-.]+$/g, ''));
    }
  });
});
