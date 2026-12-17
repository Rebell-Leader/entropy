/**
 * Pure xorshift32 for `state.rng` (docs/04 §3). The world state carries the
 * generator state as an integer; randomness, if a step ever needs it, is drawn
 * only inside `tick()` by passing `state.rng` through these functions.
 */

/** Goldens for the (13, 17, 5) xorshift32: 1 → 270369 → 67634689 → … */
export function xorshift32(state: number): number {
  let x = state >>> 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

/** Maps any seed to a non-zero uint32 generator state (0 is the fixed point of xorshift). */
export function normalizeSeed(seed: number): number {
  const s = seed >>> 0;
  return s === 0 ? 0x9e3779b9 : s;
}
