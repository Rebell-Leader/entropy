import { readFileSync } from 'node:fs';
import type { Controller, Policy, RolloutSummary, WorldState } from '../src/contracts';
import { NodeRolloutHost } from '../src/hosts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, defaultSettings, fork, hash } from '../src/sim';

const FIXTURE_DIR = new URL('../server/fixtures/controllers/', import.meta.url);
const RUN_TICKS = 1200;
const WINDOW_TICKS = 600;
const POWER_TICKS = 4800;

function fixtureController(name: string): Controller {
  return {
    kind: 'code',
    code: readFileSync(new URL(`${name}.js`, FIXTURE_DIR), 'utf8'),
  };
}

const defaultController = fixtureController('default');
const congestionController = fixtureController('congestion');
const backupGuardController = fixtureController('backup_guard');

const backupAlwaysPolicy: Policy = {
  v: 1,
  name: 'backup-always',
  base: {
    ...defaultSettings(splitRiverScenario),
    backup: { enabled: true, minBatteryPct: 0 },
  },
  rules: [],
};
const backupAlwaysController: Controller = { kind: 'policy', policy: backupAlwaysPolicy };

interface RowSpec {
  experiment: string;
  controllerName: string;
  controller: Controller;
  setup?: (state: WorldState) => void;
}

function closeCentral(state: WorldState): void {
  const result = applyCommand(splitRiverScenario, state, {
    id: 'calibrate_close_central',
    expectedRevision: state.revision,
    cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
  });
  if (!result.ok) throw new Error(`calibrate close_crossing rejected: ${result.reason}`);
}

function addSixHaulers(state: WorldState): void {
  const result = applyCommand(splitRiverScenario, state, {
    id: 'calibrate_add_units',
    expectedRevision: state.revision,
    cmd: { kind: 'add_units', count: 6 },
  });
  if (!result.ok) throw new Error(`calibrate add_units rejected: ${result.reason}`);
}

const mainRows: RowSpec[] = [
  { experiment: 'undisturbed', controllerName: 'default.js', controller: defaultController },
  { experiment: 'undisturbed', controllerName: 'congestion.js', controller: congestionController },
  {
    experiment: 'central closed 600',
    controllerName: 'default.js',
    controller: defaultController,
    setup: closeCentral,
  },
  {
    experiment: 'central closed 600',
    controllerName: 'congestion.js',
    controller: congestionController,
    setup: closeCentral,
  },
  {
    experiment: 'backup always on',
    controllerName: 'policy:backup-always',
    controller: backupAlwaysController,
  },
  {
    experiment: '+6 haulers',
    controllerName: 'default.js',
    controller: defaultController,
    setup: addSixHaulers,
  },
  {
    experiment: '+6 haulers',
    controllerName: 'congestion.js',
    controller: congestionController,
    setup: addSixHaulers,
  },
  { experiment: 'undisturbed', controllerName: 'backup_guard.js', controller: backupGuardController },
];

const powerRows: { name: string; controller: Controller }[] = [
  { name: 'default.js', controller: defaultController },
  { name: 'policy:backup-always', controller: backupAlwaysController },
  { name: 'backup_guard.js', controller: backupGuardController },
];

interface CalibrationRow {
  experiment: string;
  controller: string;
  exportsFirst: number;
  exportsSecond: number;
  minBatteryPct: number;
  laneTrips: number[];
}

interface PowerRow {
  controller: string;
  checkpoints: number[];
  minBatteryPct: number;
}

const host = new NodeRolloutHost(splitRiverScenario);
const warm = buildSplitRiverWarmStart(1);

async function evaluate(spec: RowSpec, horizon: number): Promise<RolloutSummary> {
  const snapshot = fork(warm);
  if (spec.setup) spec.setup(snapshot);
  const outcome = await host.evaluate({
    snapshot,
    controller: spec.controller,
    horizon,
  });
  if (!outcome.ok) {
    throw new Error(`${spec.experiment} / ${spec.controllerName}: ${outcome.reason}`);
  }
  return outcome.summary;
}

function sumRange(values: number[], start: number, end: number): number {
  let sum = 0;
  for (let i = start; i < end && i < values.length; i++) sum += values[i] ?? 0;
  return sum;
}

function padEnd(value: string, width: number): string {
  return value.length >= width ? value : value + ' '.repeat(width - value.length);
}

function padStart(value: string, width: number): string {
  return value.length >= width ? value : ' '.repeat(width - value.length) + value;
}

function formatRow(row: CalibrationRow): string {
  const trips = splitRiverScenario.lanes
    .map((lane, i) => `${lane.id}=${row.laneTrips[i] ?? 0}`)
    .join(' ');
  return [
    padEnd(row.experiment, 22),
    padEnd(row.controller, 22),
    padStart(String(row.exportsFirst), 9),
    padStart(String(row.exportsSecond), 9),
    padStart(String(row.minBatteryPct), 8),
    ` ${trips}`,
  ].join(' ');
}

function formatPowerRow(row: PowerRow): string {
  const cells = row.checkpoints.map((value) => padStart(String(value), 9));
  while (cells.length < 4) cells.push(padStart('0', 9));
  return [
    padEnd(row.controller, 22),
    ...cells,
    padStart(String(row.minBatteryPct), 8),
  ].join(' ');
}

console.log(
  `warm start (${warm.tick} ticks): exports=${warm.exports} minBattery=${warm.stats.minBattery} hash=${hash(warm)}`,
);
console.log(
  `calibration: ${RUN_TICKS} ticks from warm start, exports per ${WINDOW_TICKS}-tick window (real fixtures via NodeRolloutHost)`,
);
console.log(
  `${padEnd('experiment', 22)} ${padEnd('controller', 22)} ${padStart('exp600a', 9)} ${padStart('exp600b', 9)} ${padStart('minBatt%', 8)} laneTrips`,
);
console.log('-'.repeat(110));

const windowCount = Math.floor(WINDOW_TICKS / 100);
for (const spec of mainRows) {
  const summary = await evaluate(spec, RUN_TICKS);
  const row: CalibrationRow = {
    experiment: spec.experiment,
    controller: spec.controllerName,
    exportsFirst: sumRange(summary.exportsByWindow, 0, windowCount),
    exportsSecond: sumRange(summary.exportsByWindow, windowCount, windowCount * 2),
    minBatteryPct: summary.minBatteryPct,
    laneTrips: summary.lanes.map((lane) => lane.trips),
  };
  console.log(formatRow(row));
}

console.log(`power calibration: ${POWER_TICKS} undisturbed ticks from warm start`);
console.log(
  `${padEnd('controller', 22)} ${padStart('exp1200', 9)} ${padStart('exp2400', 9)} ${padStart('exp3600', 9)} ${padStart('exp4800', 9)} ${padStart('minBatt%', 8)}`,
);
console.log('-'.repeat(90));

const computedPowerRows: PowerRow[] = [];
for (const spec of powerRows) {
  const summary = await evaluate(
    { experiment: 'undisturbed', controllerName: spec.name, controller: spec.controller },
    POWER_TICKS,
  );
  const checkpoints = [12, 24, 36, 48].map((count) =>
    sumRange(summary.exportsByWindow, 0, count),
  );
  const row: PowerRow = {
    controller: spec.name,
    checkpoints,
    minBatteryPct: summary.minBatteryPct,
  };
  computedPowerRows.push(row);
  console.log(formatPowerRow(row));
}

const backupOn = computedPowerRows[1]!.checkpoints[3] ?? 0;
const backupGuard = computedPowerRows[2]!.checkpoints[3] ?? 0;
if (backupGuard > 0) {
  const gapPct = ((backupGuard - backupOn) / backupGuard) * 100;
  console.log(
    `target 6: backup always on ${backupOn} vs backup_guard ${backupGuard} over 4,800 ticks = ${gapPct.toFixed(1)}% below`,
  );
}

host.dispose();
