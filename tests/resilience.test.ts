import { describe, expect, it } from 'vitest';
import { resilience } from '../src/search';

const reference = [4, 2, 2, 2, 4, 2, 1, 3, 2, 2, 3, 2, 2, 2, 2, 3, 3, 2];

describe('chaos-round resilience scoring (WP9 step 1, revised T1)', () => {
  it('uses total ratio and matches the hand-checked 26-export case', () => {
    const actual = [4, 2, 2, 3, 2, 1, 2, 0, 1, 2, 1, 2, 0, 1, 1, 1, 0, 1];
    expect(actual.reduce((a, b) => a + b, 0)).toBe(26);
    const result = resilience(actual, reference);
    expect(result.percent).toBe(60.5);
    expect(result.worstStretchPercent).toBe(28.6);
    expect(result.scoredWindows).toBe(18);
    expect(result.skippedWindows).toBe(0);
  });

  it('matches the hand-checked 33-export and 43-export cases', () => {
    const thirtyThree = resilience(
      [4, 2, 2, 3, 3, 0, 2, 2, 3, 2, 1, 1, 1, 2, 1, 1, 1, 2],
      reference,
    );
    expect(thirtyThree.percent).toBe(76.7);
    expect(thirtyThree.worstStretchPercent).toBe(50);
    const full = resilience(
      [4, 2, 2, 3, 2, 3, 2, 2, 2, 3, 2, 3, 2, 2, 2, 3, 3, 1],
      reference,
    );
    expect(full.percent).toBe(100);
    expect(full.worstStretchPercent).toBe(92.9);
  });

  it('skips zero-reference windows and zero-reference stretches', () => {
    const result = resilience(
      [4, 2, 0, 2, 4, 2, 1, 3],
      [4, 2, 0, 2, 4, 2, 1, 3],
    );
    expect(result.percent).toBe(100);
    expect(result.scoredWindows).toBe(7);
    expect(result.skippedWindows).toBe(1);
    const allZero = resilience([10, 20], [0, 0]);
    expect(allZero.percent).toBe(0);
    expect(allZero.worstStretchPercent).toBe(0);
    expect(allZero.scoredWindows).toBe(0);
    expect(allZero.skippedWindows).toBe(2);
  });

  it('rounds to one decimal and caps at 100%', () => {
    const rounded = resilience(
      [1, 1, 1, 1, 1, 1],
      [3, 3, 3, 3, 3, 3],
    );
    expect(rounded.percent).toBe(33.3);
    expect(rounded.worstStretchPercent).toBe(33.3);
    expect(rounded.scoredWindows).toBe(6);
    expect(rounded.skippedWindows).toBe(0);
    const capped = resilience(
      [200, 50, 10, 10, 10, 10],
      [100, 100, 10, 10, 10, 10],
    );
    expect(capped.percent).toBe(100);
    expect(capped.worstStretchPercent).toBe(100);
  });
});
