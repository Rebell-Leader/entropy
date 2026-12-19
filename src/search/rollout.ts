import type {
  Assign,
  Decide,
  RolloutCommand,
  RolloutSummary,
  Scenario,
  WorldState,
} from '../contracts';
import { applyCommand, fork, hash, tick } from '../sim';

const PHYSICS = { aetherite: null };

export interface RolloutRun {
  summary: RolloutSummary;
  faults: number;
  state: WorldState;
}

/**
 * Run a fork of `snapshot` for `horizon` ticks with `decide` (docs/04 §9).
 * Stats are reset on the fork so the summary covers only the horizon
 * (review steer C.2); `snapshot` itself is never mutated.
 */
export function runRollout(
  scenario: Scenario,
  snapshot: WorldState,
  decide: Decide,
  horizon: number,
  commands?: RolloutCommand[],
  assign?: Assign,
): RolloutRun {
  const state = fork(snapshot);
  const startTick = state.tick;
  const startWindow = Math.floor(startTick / 100);
  const startExports = state.exports;
  const startFaults = state.controllerFaults;
  resetStatsForRollout(scenario, state);
  const orderedCommands =
    commands === undefined
      ? []
      : commands.slice().sort((a, b) => a.tick - b.tick);
  let commandIndex = 0;

  for (let t = 0; t < horizon; t++) {
    const nextTick = state.tick + 1;
    while (
      commandIndex < orderedCommands.length &&
      orderedCommands[commandIndex]!.tick === nextTick
    ) {
      const command = orderedCommands[commandIndex]!;
      applyCommand(scenario, state, {
        id: `rollout-command-${commandIndex}`,
        expectedRevision: null,
        cmd: command.cmd,
      });
      commandIndex += 1;
    }
    tick(scenario, state, PHYSICS, decide, assign);
  }

  const faults = state.controllerFaults - startFaults;
  const summary = summarize(scenario, state, {
    startWindow,
    startExports,
    horizon,
  });
  return { summary, faults, state };
}

/** `rollout(...)`: the RolloutSummary for a fork of `snapshot` advanced H ticks. */
export function rollout(
  scenario: Scenario,
  snapshot: WorldState,
  decide: Decide,
  horizon: number,
  commands?: RolloutCommand[],
  assign?: Assign,
): RolloutSummary {
  return runRollout(scenario, snapshot, decide, horizon, commands, assign).summary;
}

function resetStatsForRollout(scenario: Scenario, state: WorldState): void {
  state.stats = {
    // Keep the running export baseline at index 0 so stepStats' cumulative
    // bookkeeping stays correct while summary windows are sliced from the
    // rollout's starting window.
    exportsByWindow: [state.exports],
    minBattery: state.battery,
    stalledUnitTicks: 0,
    energyUsed: 0,
    machineTicks: scenario.machines.map(() => ({
      running: 0,
      starved: 0,
      blocked: 0,
      unpowered: 0,
    })),
    laneTrips: scenario.lanes.map(() => 0),
    laneTripTicks: scenario.lanes.map(() => 0),
    crossingPeakQueue: scenario.crossings.map(() => 0),
  };
}

function summarize(
  scenario: Scenario,
  state: WorldState,
  meta: { startWindow: number; startExports: number; horizon: number },
): RolloutSummary {
  const stats = state.stats;
  const exports = state.exports - meta.startExports;
  const windows = stats.exportsByWindow.slice(meta.startWindow);
  if (meta.startWindow === 0 && windows.length > 0) {
    windows[0] = windows[0]! - meta.startExports;
  }
  if (windows.length === 0) windows.push(0);

  const batteryCap = scenario.power.batteryCap;
  const minBatteryPct =
    batteryCap > 0 ? Math.floor((stats.minBattery * 100) / batteryCap) : 0;
  const denominator = meta.horizon > 0 ? meta.horizon : 1;

  const machines: RolloutSummary['machines'] = [];
  for (let i = 0; i < scenario.machines.length; i++) {
    const ticks = stats.machineTicks[i] ?? {
      running: 0,
      starved: 0,
      blocked: 0,
      unpowered: 0,
    };
    machines.push({
      id: scenario.machines[i]!.id,
      runningPct: (ticks.running * 100) / denominator,
      starvedPct: (ticks.starved * 100) / denominator,
      blockedPct: (ticks.blocked * 100) / denominator,
      unpoweredPct: (ticks.unpowered * 100) / denominator,
    });
  }

  const lanes: RolloutSummary['lanes'] = [];
  for (let i = 0; i < scenario.lanes.length; i++) {
    const trips = stats.laneTrips[i] ?? 0;
    const tripTicks = stats.laneTripTicks[i] ?? 0;
    lanes.push({
      id: scenario.lanes[i]!.id,
      trips,
      avgTripTicks: trips > 0 ? tripTicks / trips : 0,
    });
  }

  const crossings: RolloutSummary['crossings'] = [];
  for (let i = 0; i < scenario.crossings.length; i++) {
    crossings.push({
      id: scenario.crossings[i]!.id,
      peakQueue: stats.crossingPeakQueue[i] ?? 0,
    });
  }

  return {
    exports,
    exportsByWindow: windows,
    minBatteryPct,
    stalledUnitTicks: stats.stalledUnitTicks,
    energyPerExport: stats.energyUsed / Math.max(1, exports),
    machines,
    lanes,
    crossings,
    finalHash: hash(state),
  };
}
