import { describe, expect, it } from 'vitest';
import { resilience } from '../src/search';

describe('chaos-round resilience scoring (WP9 step 1)', () => {
  it('averages capped per-window ratios and skips/counts zero-reference windows', () => {
    const result = resilience(
      [50, 120, 0, 40, 80, 100],
      [100, 100, 0, 80, 100, 100],
    );
    expect(result.percent).toBe(76);
    expect(result.worstStretchPercent).toBe(76);
    expect(result.scoredWindows).toBe(5);
    expect(result.skippedWindows).toBe(1);
  });

  it('finds the worst 600-tick stretch across a 1,800-tick round', () => {
    const reference = Array.from({ length: 18 }, () => 100);
    const actual = [
      100, 100, 100, 100, 100, 100,
      0, 0, 0, 0, 0, 0,
      50, 50, 50, 50, 50, 50,
    ];
    const result = resilience(actual, reference);
    expect(result.percent).toBe(50);
    expect(result.worstStretchPercent).toBe(0);
    expect(result.scoredWindows).toBe(18);
    expect(result.skippedWindows).toBe(0);
  });

  it('handles all-zero references and rounds to one decimal', () => {
    expect(resilience([10, 20, 30], [0, 0, -5])).toEqual({
      percent: 0,
      worstStretchPercent: 0,
      scoredWindows: 0,
      skippedWindows: 3,
    });
    const rounded = resilience([200, 50, 1], [100, 100, 3]);
    expect(rounded.percent).toBe(61.1);
    expect(rounded.worstStretchPercent).toBe(61.1);
    expect(rounded.scoredWindows).toBe(3);
    expect(rounded.skippedWindows).toBe(0);
  });

  it('uses available windows for a short stretch and treats missing actuals as zero', () => {
    const short = resilience([50, 100], [100, 100]);
    expect(short.percent).toBe(75);
    expect(short.worstStretchPercent).toBe(75);
    const missing = resilience([50], [100, 100]);
    expect(missing.percent).toBe(25);
    expect(missing.worstStretchPercent).toBe(25);
    expect(missing.scoredWindows).toBe(2);
  });
});
