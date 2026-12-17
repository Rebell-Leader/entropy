import { createWorld, tick } from '../src/sim';
import { tinyScenario } from '../src/scenarios/tiny';

const PHYSICS = { aetherite: null };
const TICKS = 1200;
const WARMUP_RUNS = 2;
const RUNS = 20;

function runOne(): number {
  const state = createWorld(tinyScenario, 1);
  const start = performance.now();
  for (let t = 0; t < TICKS; t++) tick(tinyScenario, state, PHYSICS, () => ({}));
  return performance.now() - start;
}

for (let i = 0; i < WARMUP_RUNS; i++) runOne();

let total = 0;
let best = Infinity;
for (let i = 0; i < RUNS; i++) {
  const ms = runOne();
  total += ms;
  if (ms < best) best = ms;
}

const average = total / RUNS;
console.log(
  `bench:sim tiny scenario: ${average.toFixed(3)} ms per ${TICKS} ticks average, ${best.toFixed(3)} ms best (${RUNS} runs)`,
);
