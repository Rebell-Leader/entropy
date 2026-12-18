import type { Decide, Physics, WorldState } from '../contracts';
import { splitRiverScenario } from '../contracts/scenario-data';
import { createWorld, tick } from '../sim';

export { splitRiverScenario };

export const SPLIT_RIVER_WARM_START_TICKS = 2400;

/**
 * Warm-start builder: run 2,400 ticks under default settings and return that
 * state (WP2 step 1). The default decision returns an empty partial, which
 * normalizes to the scenario's default settings.
 */
export function buildSplitRiverWarmStart(
  seed = 1,
  ticks = SPLIT_RIVER_WARM_START_TICKS,
): WorldState {
  const state = createWorld(splitRiverScenario, seed);
  const physics: Physics = { aetherite: null };
  const decide: Decide = () => ({});
  for (let t = 0; t < ticks; t++) {
    tick(splitRiverScenario, state, physics, decide);
  }
  return state;
}
