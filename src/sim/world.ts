import type { Scenario, Settings, UnitState, WorldState } from '../contracts';
import { normalizeSeed } from './rng';

/**
 * Scenario default settings, the base every controller result is merged over
 * (docs/08 §2). Normalization values from docs/04 §6: missing lanes get
 * weight 5 and 0 min units, missing machines are appended in scenario order.
 */
export function defaultSettings(scenario: Scenario): Settings {
  return {
    lanes: scenario.lanes.map((lane) => ({ lane: lane.id, weight: 5, minUnits: 0 })),
    powerOrder: scenario.machines.map((machine) => machine.id),
    backup: { enabled: false, minBatteryPct: 0 },
    routing: 'shortest',
    avoid: [],
  };
}

/** `createWorld(scenario, seed)`: the initial world state (docs/04 §3). */
export function createWorld(scenario: Scenario, seed: number): WorldState {
  const battery = scenario.power.batteryCap;
  return {
    tick: 0,
    revision: 0,
    rng: normalizeSeed(seed),
    machines: scenario.machines.map((def) => ({
      enabled: def.startsEnabled,
      // No tick has run yet: nothing is mid-cycle, buffers start empty, so the
      // honest status is `disabled` for the backup mine and `starved` for the rest.
      cycle: -1,
      status: def.startsEnabled ? 'starved' : 'disabled',
      in: def.inputs.map((input) => ({ item: input.item, stock: 0, reserved: 0 })),
      out: def.outputs.map((output) => ({ item: output.item, stock: 0, reserved: 0 })),
    })),
    units: newUnits(scenario),
    edgeLoad: scenario.edges.map(() => 0),
    crossingOpen: scenario.crossings.map(() => true),
    portBusyUntil: scenario.machines.map(() => 0),
    battery,
    effects: [],
    pending: [],
    seenCommandIds: [],
    lastPlayerCommandTick: -1,
    controllerId: 'default',
    settings: defaultSettings(scenario),
    controllerFaults: 0,
    exports: 0,
    stats: {
      exportsByWindow: [0],
      minBattery: battery,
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
    },
  };
}

/** `fork(state)`: a deep, independent copy (docs/03 §2). */
export function fork(state: WorldState): WorldState {
  return structuredClone(state);
}

function newUnits(scenario: Scenario): UnitState[] {
  const units: UnitState[] = [];
  for (let i = 1; i <= scenario.fleet.haulers; i++) {
    units.push({
      id: i,
      at: { kind: 'node', node: scenario.fleet.startNode },
      cargo: null,
      job: null,
      wait: 0,
    });
  }
  return units;
}
