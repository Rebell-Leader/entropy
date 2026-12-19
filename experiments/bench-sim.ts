import type { Assign } from '../src/contracts';
import { createWorld, tick } from '../src/sim';
import { tinyScenario } from '../src/scenarios/tiny';

const PHYSICS = { aetherite: null };
const TICKS = 1200;
const WARMUP_RUNS = 2;
const RUNS = 20;

const exampleAssign: Assign = (unit, options) => {
  let best: string | null = null;
  let bestScore = 0;
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    if (option.unitsOnLane > 3) continue;
    const time = option.toSourceTicks + option.tripTicks > 0
      ? option.toSourceTicks + option.tripTicks
      : 1;
    const score = option.qty / time;
    if (score > bestScore) {
      bestScore = score;
      best = option.lane;
    }
  }
  void unit;
  return best;
};

function runOne(withAssign = false): number {
  const state = createWorld(tinyScenario, 1);
  const start = performance.now();
  for (let t = 0; t < TICKS; t++) {
    tick(tinyScenario, state, PHYSICS, () => ({}), withAssign ? exampleAssign : undefined);
  }
  return performance.now() - start;
}

function measure(label: string, withAssign: boolean): void {
  for (let i = 0; i < WARMUP_RUNS; i++) runOne(withAssign);
  let total = 0;
  let best = Infinity;
  for (let i = 0; i < RUNS; i++) {
    const ms = runOne(withAssign);
    total += ms;
    if (ms < best) best = ms;
  }
  const average = total / RUNS;
  console.log(
    `bench:sim tiny scenario${label}: ${average.toFixed(3)} ms per ${TICKS} ticks average, ${best.toFixed(3)} ms best (${RUNS} runs)`,
  );
}

measure(' (no assign)', false);
measure(' (example assign)', true);
