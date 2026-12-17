import type { Decide, Obs, Physics, WorldState } from '../src/contracts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, fork, hash, tick } from '../src/sim';

const PHYSICS: Physics = { aetherite: null };
const RUN_TICKS = 1200;
const WINDOW_TICKS = 600;

// Mirrors of the good fixture controllers (server/fixtures/controllers/). The
// fixture source is executed through NodeRolloutHost in WP3; calibrate stays
// pure TS because controller source is never compiled outside workers.
const defaultDecide: Decide = () => ({});

const congestionDecide: Decide = (obs: Obs) => {
  const central = obs.crossings.bridge_central;
  const south = obs.crossings.bridge_south;
  const centralBlocked = !central || !central.open || central.queue >= 2;
  const southBlocked = south !== undefined && south.queue >= 4;
  const batteryOk = obs.batteryPct > 45;

  return {
    lanes: [
      { lane: 'cu', weight: centralBlocked ? 4 : 7, minUnits: centralBlocked ? 0 : 1 },
      { lane: 'pl', weight: centralBlocked ? 10 : 6, minUnits: centralBlocked ? 2 : 0 },
      { lane: 'wi', weight: 8, minUnits: 1 },
      { lane: 'ge', weight: 6, minUnits: 0 },
      { lane: 'mo', weight: 9, minUnits: 1 },
      { lane: 'bk', weight: centralBlocked ? 8 : 0, minUnits: centralBlocked ? 1 : 0 },
    ],
    powerOrder: [
      'assembly',
      'mill',
      'refinery',
      'smelter',
      'mine_copper',
      'mine_iron',
      'mine_backup',
      'dock',
    ],
    backup: { enabled: centralBlocked && batteryOk, minBatteryPct: 55 },
    routing: centralBlocked ? 'least_congested' : 'shortest',
    avoid: southBlocked ? ['bridge_south'] : [],
  };
};

const backupGuardDecide: Decide = (obs: Obs) => {
  const batteryPct = obs.batteryPct;
  return {
    backup: { enabled: batteryPct > 60, minBatteryPct: 55 },
  };
};

type ExperimentSetup = (state: WorldState) => void;

interface Experiment {
  name: string;
  setup: ExperimentSetup;
  wrap?: (decide: Decide) => Decide;
}

const experiments: Experiment[] = [
  {
    name: 'undisturbed',
    setup: () => {},
  },
  {
    name: 'central closed 600',
    setup: (state) => {
      const result = applyCommand(splitRiverScenario, state, {
        id: 'calibrate_close_central',
        expectedRevision: state.revision,
        cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
      });
      if (!result.ok) throw new Error(`calibrate close_crossing rejected: ${result.reason}`);
    },
  },
  {
    name: 'backup always on',
    setup: () => {},
    wrap: (decide) => (obs) => ({
      ...(decide(obs) as Record<string, unknown>),
      backup: { enabled: true, minBatteryPct: 0 },
    }),
  },
  {
    name: '+6 haulers',
    setup: (state) => {
      const result = applyCommand(splitRiverScenario, state, {
        id: 'calibrate_add_units',
        expectedRevision: state.revision,
        cmd: { kind: 'add_units', count: 6 },
      });
      if (!result.ok) throw new Error(`calibrate add_units rejected: ${result.reason}`);
    },
  },
];

const controllers: { name: string; decide: Decide }[] = [
  { name: 'default', decide: defaultDecide },
  { name: 'congestion', decide: congestionDecide },
];

interface CalibrationRow {
  experiment: string;
  controller: string;
  exportsFirst: number;
  exportsSecond: number;
  minBattery: number;
  laneTrips: number[];
}

function runCalibrationRow(
  warm: WorldState,
  experiment: Experiment,
  controller: { name: string; decide: Decide },
): CalibrationRow {
  const state = fork(warm);
  experiment.setup(state);
  const decide = experiment.wrap ? experiment.wrap(controller.decide) : controller.decide;

  const startExports = state.exports;
  const startTrips = state.stats.laneTrips.slice();
  let minBattery = state.battery;
  let exportsFirst = 0;

  for (let t = 0; t < RUN_TICKS; t++) {
    tick(splitRiverScenario, state, PHYSICS, decide);
    if (state.battery < minBattery) minBattery = state.battery;
    if (t === WINDOW_TICKS - 1) exportsFirst = state.exports - startExports;
  }

  const totalExports = state.exports - startExports;
  const laneTrips: number[] = [];
  for (let i = 0; i < state.stats.laneTrips.length; i++) {
    laneTrips.push(state.stats.laneTrips[i]! - startTrips[i]!);
  }

  return {
    experiment: experiment.name,
    controller: controller.name,
    exportsFirst,
    exportsSecond: totalExports - exportsFirst,
    minBattery,
    laneTrips,
  };
}

function runBackupGuardCheck(warm: WorldState): CalibrationRow {
  const state = fork(warm);
  const startExports = state.exports;
  const startTrips = state.stats.laneTrips.slice();
  let minBattery = state.battery;
  let exportsFirst = 0;
  for (let t = 0; t < RUN_TICKS; t++) {
    tick(splitRiverScenario, state, PHYSICS, backupGuardDecide);
    if (state.battery < minBattery) minBattery = state.battery;
    if (t === WINDOW_TICKS - 1) exportsFirst = state.exports - startExports;
  }
  const totalExports = state.exports - startExports;
  const laneTrips: number[] = [];
  for (let i = 0; i < state.stats.laneTrips.length; i++) {
    laneTrips.push(state.stats.laneTrips[i]! - startTrips[i]!);
  }
  return {
    experiment: 'undisturbed',
    controller: 'backup_guard',
    exportsFirst,
    exportsSecond: totalExports - exportsFirst,
    minBattery,
    laneTrips,
  };
}

interface PowerRow {
  controller: string;
  checkpoints: number[];
  minBattery: number;
}

const POWER_TICKS = 4800;

function runPowerRow(warm: WorldState, controller: string, decide: Decide): PowerRow {
  const state = fork(warm);
  const startExports = state.exports;
  const checkpoints: number[] = [];
  let minBattery = state.battery;
  for (let t = 0; t < POWER_TICKS; t++) {
    tick(splitRiverScenario, state, PHYSICS, decide);
    if (state.battery < minBattery) minBattery = state.battery;
    if ((t + 1) % RUN_TICKS === 0) checkpoints.push(state.exports - startExports);
  }
  return { controller, checkpoints, minBattery };
}

const backupAlwaysOnDecide: Decide = (obs: Obs) => ({
  ...(defaultDecide(obs) as Record<string, unknown>),
  backup: { enabled: true, minBatteryPct: 0 },
});

function formatPowerRow(row: PowerRow): string {
  const cells = row.checkpoints.map((value) => padStart(String(value), 9));
  while (cells.length < 4) cells.push(padStart('0', 9));
  return [
    padEnd(row.controller, 18),
    ...cells,
    padStart(String(row.minBattery), 8),
  ].join(' ');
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
    padEnd(row.controller, 12),
    padStart(String(row.exportsFirst), 9),
    padStart(String(row.exportsSecond), 9),
    padStart(String(row.minBattery), 8),
    ` ${trips}`,
  ].join(' ');
}

const warm = buildSplitRiverWarmStart(1);
console.log(
  `warm start (${warm.tick} ticks): exports=${warm.exports} minBattery=${warm.stats.minBattery} hash=${hash(warm)}`,
);
console.log(
  `calibration: ${RUN_TICKS} ticks from warm start, exports per ${WINDOW_TICKS}-tick window`,
);
console.log(
  `${padEnd('experiment', 22)} ${padEnd('controller', 12)} ${padStart('exp600a', 9)} ${padStart('exp600b', 9)} ${padStart('minBatt', 8)} laneTrips`,
);
console.log('-'.repeat(100));

const rows: CalibrationRow[] = [];
for (const experiment of experiments) {
  for (const controller of controllers) {
    const row = runCalibrationRow(warm, experiment, controller);
    rows.push(row);
    console.log(formatRow(row));
  }
}

const guardRow = runBackupGuardCheck(warm);
console.log(formatRow(guardRow));

console.log(`power calibration: ${POWER_TICKS} undisturbed ticks from warm start`);
console.log(
  `${padEnd('controller', 18)} ${padStart('exp1200', 9)} ${padStart('exp2400', 9)} ${padStart('exp3600', 9)} ${padStart('exp4800', 9)} ${padStart('minBatt', 8)}`,
);
console.log('-'.repeat(80));

const powerRows: PowerRow[] = [
  runPowerRow(warm, 'default', defaultDecide),
  runPowerRow(warm, 'backup always on', backupAlwaysOnDecide),
  runPowerRow(warm, 'backup_guard', backupGuardDecide),
];
for (const row of powerRows) console.log(formatPowerRow(row));

const backupOn = powerRows[1]!.checkpoints[3] ?? 0;
const backupGuard = powerRows[2]!.checkpoints[3] ?? 0;
if (backupGuard > 0) {
  const gapPct = ((backupGuard - backupOn) / backupGuard) * 100;
  console.log(
    `target 6: backup always on ${backupOn} vs backup_guard ${backupGuard} over 4,800 ticks = ${gapPct.toFixed(1)}% below`,
  );
}
