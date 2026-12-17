import type { RolloutSummary } from '../contracts';

/**
 * Ranking rule (docs/03 §4): exports descending, then stalled unit-ticks
 * ascending, then energy per export ascending. Negative means `a` ranks
 * before `b`, matching Array.prototype.sort.
 */
export function compareRollouts(a: RolloutSummary, b: RolloutSummary): number {
  if (a.exports !== b.exports) return b.exports - a.exports;
  if (a.stalledUnitTicks !== b.stalledUnitTicks) {
    return a.stalledUnitTicks - b.stalledUnitTicks;
  }
  if (a.energyPerExport !== b.energyPerExport) {
    return a.energyPerExport - b.energyPerExport;
  }
  return 0;
}

/** Return a new array sorted best-first; ties keep their input order. */
export function rankRollouts<T extends { rollout: RolloutSummary }>(items: T[]): T[] {
  return items.slice().sort((a, b) => compareRollouts(a.rollout, b.rollout));
}
