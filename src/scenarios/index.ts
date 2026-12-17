import type { Scenario } from '../contracts';
import { splitRiverScenario } from './split-river';
import { tinyScenario } from './tiny';

/** Scenario lookup by id for hosts and experiments. */
export function getScenario(id: string): Scenario | null {
  if (id === tinyScenario.id) return tinyScenario;
  if (id === splitRiverScenario.id) return splitRiverScenario;
  return null;
}

export {
  SPLIT_RIVER_WARM_START_TICKS,
  buildSplitRiverWarmStart,
  splitRiverScenario,
} from './split-river';
export { tinyScenario } from './tiny';
