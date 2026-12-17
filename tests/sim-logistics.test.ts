import { describe, expect, it } from 'vitest';
import type {
  Item,
  MachineDef,
  Scenario,
  UnitState,
  WorldState,
} from '../src/contracts';
import {
  createWorld,
  stepBelts,
  stepCommands,
  stepDispatch,
  stepMachines,
  stepMovement,
  stepPower,
  stepTransfers,
  tick,
} from '../src/sim';
import { findRoute } from '../src/sim/router';
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };
const noopDecide = () => null;
const ITEMS: Item[] = ['iron_ore', 'copper_ore', 'plate', 'wire', 'gear', 'module'];

const routeScenario: Scenario = {
  ...tinyScenario,
  id: 'route_test',
  nodes: [
    { id: 'n_a', x: 0, y: 0 },
    { id: 'n_b', x: 1, y: 0 },
    { id: 'n_c', x: 0, y: 1 },
    { id: 'n_d', x: 1, y: 1 },
  ],
  edges: [
    { id: 'e_ab', from: 'n_a', to: 'n_b', lengthTicks: 10, capacity: 2 },
    { id: 'e_bd', from: 'n_b', to: 'n_d', lengthTicks: 10, capacity: 2 },
    { id: 'e_ac', from: 'n_a', to: 'n_c', lengthTicks: 14, capacity: 2 },
    { id: 'e_cd', from: 'n_c', to: 'n_d', lengthTicks: 14, capacity: 2 },
  ],
  crossings: [
    { id: 'x_ab', edges: ['e_ab'] },
    { id: 'x_cd', edges: ['e_cd'] },
  ],
};

const fromMachine: MachineDef = {
  id: 'm_from',
  kind: 'mine',
  node: 'n_d',
  inputs: [],
  outputs: [{ item: 'plate', qty: 1 }],
  cycleTicks: 40,
  draw: 1,
  bufferCap: 12,
  serviceTicks: 1,
  startsEnabled: true,
};

const toMachine: MachineDef = {
  id: 'm_to',
  kind: 'dock',
  node: 'n_a',
  inputs: [{ item: 'plate', qty: 1 }],
  outputs: [],
  cycleTicks: 0,
  draw: 0,
  bufferCap: 12,
  serviceTicks: 1,
  startsEnabled: true,
};

const replanScenario: Scenario = {
  ...routeScenario,
  id: 'replan_test',
  machines: [fromMachine, toMachine],
  lanes: [{ id: 'x', item: 'plate', from: 'm_from', to: 'm_to' }],
  crossings: [{ id: 'x_ab', edges: ['e_ab'] }],
};

const twoLaneScenario: Scenario = {
  ...tinyScenario,
  id: 'tiny_two_lanes',
  lanes: [
    { id: 'pl', item: 'plate', from: 'smelter_t', to: 'dock_t' },
    { id: 'pl2', item: 'plate', from: 'smelter_t', to: 'dock_t' },
  ],
};

const narrowBridgeScenario: Scenario = {
  ...tinyScenario,
  id: 'tiny_narrow_bridge',
  edges: tinyScenario.edges.map((edge) =>
    edge.id === 'e_west_east' ? { ...edge, capacity: 1 } : edge,
  ),
};

function edgeIndex(scenario: Scenario, id: string): number {
  return scenario.edges.findIndex((edge) => edge.id === id);
}

function machineIndex(scenario: Scenario, id: string): number {
  return scenario.machines.findIndex((machine) => machine.id === id);
}

function jobFor(
  lane: string,
  qty: number,
  phase: UnitState['job'] extends infer J
    ? J extends { phase: infer P }
      ? P
      : never
    : never,
  path: string[],
): NonNullable<UnitState['job']> {
  return { lane, qty, phase, path, busyUntil: 0 };
}

function itemTotals(state: WorldState): Record<Item, number> {
  const totals: Record<Item, number> = {
    iron_ore: 0,
    copper_ore: 0,
    plate: 0,
    wire: 0,
    gear: 0,
    module: 0,
  };
  for (const machine of state.machines) {
    for (const buffer of machine.in) totals[buffer.item] += buffer.stock;
    for (const buffer of machine.out) totals[buffer.item] += buffer.stock;
  }
  for (const unit of state.units) {
    if (unit.cargo) totals[unit.cargo.item] += unit.cargo.qty;
  }
  return totals;
}

function checkI2(scenario: Scenario, state: WorldState): string[] {
  const errors: string[] = [];
  for (let m = 0; m < state.machines.length; m++) {
    const def = scenario.machines[m]!;
    const machine = state.machines[m]!;
    for (let b = 0; b < machine.out.length; b++) {
      const buf = machine.out[b]!;
      if (buf.reserved < 0) errors.push(`m${m}.out[${b}].reserved ${buf.reserved} < 0`);
      if (buf.reserved > buf.stock) {
        errors.push(`m${m}.out[${b}].reserved ${buf.reserved} > stock ${buf.stock}`);
      }
    }
    for (let b = 0; b < machine.in.length; b++) {
      const buf = machine.in[b]!;
      if (buf.reserved < 0) errors.push(`m${m}.in[${b}].reserved ${buf.reserved} < 0`);
      if (buf.stock + buf.reserved > def.bufferCap) {
        errors.push(
          `m${m}.in[${b}] stock+reserved ${buf.stock + buf.reserved} > cap ${def.bufferCap}`,
        );
      }
    }
  }
  return errors;
}

function checkI5(scenario: Scenario, state: WorldState): string[] {
  const errors: string[] = [];
  const expectedOut = state.machines.map((machine) => machine.out.map(() => 0));
  const expectedIn = state.machines.map((machine) => machine.in.map(() => 0));

  for (const unit of state.units) {
    const job = unit.job;
    if (!job) continue;
    const lane = scenario.lanes.find((entry) => entry.id === job.lane);
    if (!lane) {
      errors.push(`unit ${unit.id} job references missing lane ${job.lane}`);
      continue;
    }
    const sourceIdx = machineIndex(scenario, lane.from);
    const destIdx = machineIndex(scenario, lane.to);
    if (sourceIdx < 0 || destIdx < 0) {
      errors.push(`lane ${lane.id} references missing machine`);
      continue;
    }
    const outIdx = scenario.machines[sourceIdx]!.outputs.findIndex((b) => b.item === lane.item);
    const inIdx = scenario.machines[destIdx]!.inputs.findIndex((b) => b.item === lane.item);
    if (outIdx < 0 || inIdx < 0) {
      errors.push(`lane ${lane.id} item ${lane.item} missing buffer`);
      continue;
    }
    if (job.phase === 'to_source' || job.phase === 'loading') {
      expectedOut[sourceIdx]![outIdx] = expectedOut[sourceIdx]![outIdx]! + job.qty;
      expectedIn[destIdx]![inIdx] = expectedIn[destIdx]![inIdx]! + job.qty;
    } else {
      expectedIn[destIdx]![inIdx] = expectedIn[destIdx]![inIdx]! + job.qty;
    }
  }

  for (let m = 0; m < state.machines.length; m++) {
    const machine = state.machines[m]!;
    for (let b = 0; b < machine.out.length; b++) {
      const actual = machine.out[b]!.reserved;
      const expected = expectedOut[m]![b]!;
      if (actual !== expected) {
        errors.push(`m${m}.out[${b}].reserved ${actual} != expected ${expected}`);
      }
    }
    for (let b = 0; b < machine.in.length; b++) {
      const actual = machine.in[b]!.reserved;
      const expected = expectedIn[m]![b]!;
      if (actual !== expected) {
        errors.push(`m${m}.in[${b}].reserved ${actual} != expected ${expected}`);
      }
    }
  }
  return errors;
}

describe('Dijkstra router', () => {
  it('finds the shortest path by lengthTicks on the tiny scenario', () => {
    const state = createWorld(tinyScenario, 1);
    const route = findRoute(tinyScenario, state, 'n_west', 'n_east');
    expect(route).toEqual({ path: ['e_west_east'], cost: 8 });
    expect(findRoute(tinyScenario, state, 'n_east', 'n_east')).toEqual({ path: [], cost: 0 });
  });

  it('adds edgeLoad * 10 when routing is least_congested', () => {
    const state = createWorld(routeScenario, 1);
    expect(findRoute(routeScenario, state, 'n_a', 'n_d')).toEqual({
      path: ['e_ab', 'e_bd'],
      cost: 20,
    });

    state.settings.routing = 'least_congested';
    state.edgeLoad[0] = 2; // e_ab: 10 + 20 = 30, plus e_bd 10 => 40
    expect(findRoute(routeScenario, state, 'n_a', 'n_d')).toEqual({
      path: ['e_ac', 'e_cd'],
      cost: 28,
    });
  });

  it('adds 1,000 for edges of avoided crossings and excludes closed crossings', () => {
    const state = createWorld(routeScenario, 1);
    state.settings.avoid = ['x_ab'];
    expect(findRoute(routeScenario, state, 'n_a', 'n_d')).toEqual({
      path: ['e_ac', 'e_cd'],
      cost: 28,
    });

    state.settings.avoid = [];
    state.crossingOpen = [false, true];
    expect(findRoute(routeScenario, state, 'n_a', 'n_d')).toEqual({
      path: ['e_ac', 'e_cd'],
      cost: 28,
    });

    state.crossingOpen = [false, false];
    expect(findRoute(routeScenario, state, 'n_a', 'n_d')).toBeNull();
  });
});

describe('stepDispatch (tick step 6)', () => {
  it('picks an eligible lane, reserves source out and destination in, and plans a path to the source', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[1]!.out[0]!.stock = 4;
    state.units[0]!.at = { kind: 'node', node: 'n_west' };
    stepDispatch(tinyScenario, state);

    const unit = state.units[0]!;
    expect(unit.job).toEqual({
      lane: 'pl',
      qty: 4,
      phase: 'to_source',
      path: ['e_west_east'],
      busyUntil: 0,
    });
    expect(state.machines[1]!.out[0]!.reserved).toBe(4);
    expect(state.machines[2]!.in[0]!.reserved).toBe(4);
    expect(state.units[1]!.job).toBeNull(); // no unreserved stock left
  });

  it('limits qty by cargo capacity, unreserved source stock and unreserved destination space', () => {
    const capped: Scenario = { ...tinyScenario, fleet: { ...tinyScenario.fleet, cargoCap: 3 } };
    const state = createWorld(capped, 1);
    state.machines[1]!.out[0]!.stock = 2;
    state.machines[2]!.in[0]!.stock = 11;
    stepDispatch(capped, state);
    expect(state.units[0]!.job?.qty).toBe(1);

    const weightZero = createWorld(tinyScenario, 1);
    weightZero.machines[1]!.out[0]!.stock = 2;
    weightZero.settings.lanes[0]!.weight = 0;
    stepDispatch(tinyScenario, weightZero);
    expect(weightZero.units[0]!.job).toBeNull();
    expect(weightZero.machines[1]!.out[0]!.reserved).toBe(0);
  });

  it('serves a lane with positive minUnits - unitsOnLane before scoring weights', () => {
    const state = createWorld(twoLaneScenario, 1);
    state.machines[1]!.out[0]!.stock = 4;
    state.settings.lanes = [
      { lane: 'pl', weight: 1, minUnits: 1 },
      { lane: 'pl2', weight: 9, minUnits: 0 },
    ];

    stepDispatch(twoLaneScenario, state);
    expect(state.units[0]!.job?.lane).toBe('pl');

    // pl now has one unit on it: minUnits - unitsOnLane is 0, so fall back to score.
    state.units[1]!.at = { kind: 'node', node: 'n_east' };
    state.machines[1]!.out[0]!.stock = 8;
    stepDispatch(twoLaneScenario, state);
    expect(state.units[1]!.job?.lane).toBe('pl2');
  });

  it('breaks score ties by scenario lane order and prefers larger weights', () => {
    const tie = createWorld(twoLaneScenario, 1);
    tie.machines[1]!.out[0]!.stock = 4;
    stepDispatch(twoLaneScenario, tie);
    expect(tie.units[0]!.job?.lane).toBe('pl');

    const weighted = createWorld(twoLaneScenario, 1);
    weighted.machines[1]!.out[0]!.stock = 4;
    weighted.settings.lanes = [
      { lane: 'pl', weight: 1, minUnits: 0 },
      { lane: 'pl2', weight: 9, minUnits: 0 },
    ];
    stepDispatch(twoLaneScenario, weighted);
    expect(weighted.units[0]!.job?.lane).toBe('pl2');
  });

  it('processes units without jobs in id order', () => {
    const state = createWorld(tinyScenario, 1);
    state.units[0]!.id = 5;
    state.units[1]!.id = 2;
    state.machines[1]!.out[0]!.stock = 1;
    stepDispatch(tinyScenario, state);
    expect(state.units[1]!.job).not.toBeNull();
    expect(state.units[0]!.job).toBeNull();
  });
});

describe('stepMovement (tick step 7)', () => {
  it('enters the next edge when capacity and crossing allow, incrementing edgeLoad', () => {
    const state = createWorld(tinyScenario, 1);
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_west' };
    unit.job = jobFor('pl', 1, 'to_source', ['e_west_east']);
    stepMovement(tinyScenario, state);

    expect(unit.at).toEqual({ kind: 'edge', edge: 'e_west_east', t: 0, tEnd: 8 });
    expect(unit.job?.path).toEqual([]);
    expect(state.edgeLoad[edgeIndex(tinyScenario, 'e_west_east')]).toBe(1);
  });

  it('advances along an edge and arrives at tEnd, decrementing edgeLoad', () => {
    const state = createWorld(tinyScenario, 1);
    const unit = state.units[0]!;
    unit.at = { kind: 'edge', edge: 'e_west_east', t: 6, tEnd: 8 };
    unit.job = jobFor('pl', 1, 'to_source', []);
    const idx = edgeIndex(tinyScenario, 'e_west_east');
    state.edgeLoad[idx] = 1;

    stepMovement(tinyScenario, state);
    expect(unit.at).toEqual({ kind: 'edge', edge: 'e_west_east', t: 7, tEnd: 8 });
    expect(state.edgeLoad[idx]).toBe(1);

    stepMovement(tinyScenario, state);
    expect(unit.at).toEqual({ kind: 'node', node: 'n_east' });
    expect(state.edgeLoad[idx]).toBe(0);
  });

  it('respects edge capacity and processes units by wait descending then id', () => {
    const state = createWorld(narrowBridgeScenario, 1);
    const u1 = state.units[0]!;
    const u2 = state.units[1]!;
    u1.at = { kind: 'node', node: 'n_west' };
    u2.at = { kind: 'node', node: 'n_west' };
    u1.job = jobFor('pl', 1, 'to_source', ['e_west_east']);
    u2.job = jobFor('pl', 1, 'to_source', ['e_west_east']);
    u1.wait = 0;
    u2.wait = 5;
    stepMovement(narrowBridgeScenario, state);

    expect(u2.at.kind).toBe('edge');
    expect(u1.at.kind).toBe('node');
    expect(u1.wait).toBe(1);
    expect(state.edgeLoad[edgeIndex(narrowBridgeScenario, 'e_west_east')]).toBe(1);
  });

  it('stops new entries when the crossing is closed but lets occupants finish crossing', () => {
    const state = createWorld(tinyScenario, 1);
    state.crossingOpen = [false];
    const occupant = state.units[0]!;
    const waiter = state.units[1]!;
    occupant.at = { kind: 'edge', edge: 'e_west_east', t: 7, tEnd: 8 };
    occupant.job = jobFor('pl', 1, 'to_dest', ['e_east_dock']);
    waiter.at = { kind: 'node', node: 'n_west' };
    waiter.job = jobFor('pl', 1, 'to_source', ['e_west_east']);
    state.edgeLoad[edgeIndex(tinyScenario, 'e_west_east')] = 1;

    stepMovement(tinyScenario, state);
    expect(occupant.at).toEqual({ kind: 'node', node: 'n_east' });
    expect(state.edgeLoad[edgeIndex(tinyScenario, 'e_west_east')]).toBe(0);
    expect(waiter.at).toEqual({ kind: 'node', node: 'n_west' });
    expect(waiter.wait).toBe(1);
  });

  it('closing the crossing through a command in tick() stops new entries and lets occupants finish', () => {
    const state = createWorld(tinyScenario, 1);
    const occupant = state.units[0]!;
    const waiter = state.units[1]!;
    occupant.at = { kind: 'edge', edge: 'e_west_east', t: 7, tEnd: 8 };
    occupant.job = jobFor('pl', 1, 'to_dest', ['e_east_dock']);
    waiter.at = { kind: 'node', node: 'n_west' };
    waiter.job = jobFor('pl', 1, 'to_source', ['e_west_east']);
    state.edgeLoad[edgeIndex(tinyScenario, 'e_west_east')] = 1;
    state.pending = [
      {
        envelope: {
          id: 'close_bridge',
          expectedRevision: null,
          cmd: { kind: 'close_crossing', target: 'bridge_tiny', durationTicks: 100 },
        },
        effectiveTick: 0,
      },
    ];

    tick(tinyScenario, state, physics, noopDecide);
    expect(state.crossingOpen).toEqual([false]);
    expect(occupant.at).toEqual({ kind: 'node', node: 'n_east' });
    expect(state.edgeLoad[edgeIndex(tinyScenario, 'e_west_east')]).toBe(0);
    expect(waiter.at).toEqual({ kind: 'node', node: 'n_west' });
    expect(waiter.wait).toBe(1);
  });

  it('multiplies tEnd by active slow_loaded_units only for loaded units', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 10;
    state.effects = [{ id: 'slow', kind: 'slow_loaded_units', target: null, value: 3, untilTick: 100 }];
    const loaded = state.units[0]!;
    const empty = state.units[1]!;
    loaded.at = { kind: 'node', node: 'n_east' };
    loaded.cargo = { item: 'plate', qty: 1 };
    loaded.job = jobFor('pl', 1, 'to_dest', ['e_east_dock']);
    empty.at = { kind: 'node', node: 'n_west' };
    empty.cargo = null;
    empty.job = jobFor('pl', 1, 'to_source', ['e_west_east']);

    stepMovement(tinyScenario, state);
    expect(loaded.at).toEqual({ kind: 'edge', edge: 'e_east_dock', t: 0, tEnd: 24 });
    expect(empty.at).toEqual({ kind: 'edge', edge: 'e_west_east', t: 0, tEnd: 8 });
  });

  it('replans the path when wait reaches 20', () => {
    const state = createWorld(replanScenario, 1);
    state.crossingOpen = [false];
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_a' };
    unit.job = jobFor('x', 1, 'to_source', ['e_ab', 'e_bd']);

    for (let i = 0; i < 19; i++) stepMovement(replanScenario, state);
    expect(unit.job?.path).toEqual(['e_ab', 'e_bd']);
    expect(unit.wait).toBe(19);

    stepMovement(replanScenario, state);
    expect(unit.wait).toBe(20);
    expect(unit.job?.path).toEqual(['e_ac', 'e_cd']);

    stepMovement(replanScenario, state);
    expect(unit.at.kind).toBe('edge');
    expect(unit.wait).toBe(0);
  });

  it('cancels the job and releases its reservations when wait reaches 100', () => {
    const state = createWorld(tinyScenario, 1);
    state.crossingOpen = [false];
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_west' };
    unit.job = jobFor('pl', 2, 'to_source', ['e_west_east']);
    state.machines[1]!.out[0]!.stock = 2;
    state.machines[1]!.out[0]!.reserved = 2;
    state.machines[2]!.in[0]!.reserved = 2;

    for (let i = 0; i < 99; i++) stepMovement(tinyScenario, state);
    expect(unit.job).not.toBeNull();
    expect(unit.wait).toBe(99);
    expect(state.machines[1]!.out[0]!.reserved).toBe(2);

    stepMovement(tinyScenario, state);
    expect(unit.job).toBeNull();
    expect(unit.wait).toBe(0);
    expect(state.machines[1]!.out[0]!.reserved).toBe(0);
    expect(state.machines[2]!.in[0]!.reserved).toBe(0);
  });

  it('treats an empty path away from the target as blocked and replans when the crossing reopens', () => {
    const allClosed: Scenario = {
      ...replanScenario,
      id: 'all_closed',
      crossings: [
        { id: 'x_ab', edges: ['e_ab'] },
        { id: 'x_cd', edges: ['e_cd'] },
      ],
    };
    const state = createWorld(allClosed, 1);
    state.crossingOpen = [false, false];
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_a' };
    unit.job = jobFor('x', 1, 'to_source', []);

    stepMovement(allClosed, state);
    expect(unit.wait).toBe(1);
    expect(unit.job?.path).toEqual([]);

    for (let i = 0; i < 19; i++) stepMovement(allClosed, state);
    expect(unit.wait).toBe(20);
    expect(unit.job?.path).toEqual([]);

    state.crossingOpen = [true, true];
    stepMovement(allClosed, state, true);
    expect(unit.at.kind).toBe('edge');
    expect(unit.wait).toBe(0);
    expect(unit.job?.path).toEqual(['e_bd']);
  });

  it('clears the path on a failed replan instead of keeping a closed crossing', () => {
    const allClosed: Scenario = {
      ...replanScenario,
      id: 'all_closed_path',
      crossings: [
        { id: 'x_ab', edges: ['e_ab'] },
        { id: 'x_cd', edges: ['e_cd'] },
      ],
    };
    const state = createWorld(allClosed, 1);
    state.crossingOpen = [false, false];
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_a' };
    unit.job = jobFor('x', 1, 'to_source', ['e_ac', 'e_cd']);

    stepMovement(allClosed, state, true);
    expect(unit.job?.path).toEqual([]);
    expect(unit.wait).toBe(1);
  });

  it('never cancels a to_dest job at wait 100 and delivers once the crossing reopens', () => {
    const state = createWorld(tinyScenario, 1);
    state.crossingOpen = [false];
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_west' };
    unit.cargo = { item: 'plate', qty: 2 };
    unit.job = jobFor('pl', 2, 'to_dest', []);
    state.machines[2]!.in[0]!.reserved = 2;

    for (let i = 0; i < 150; i++) stepMovement(tinyScenario, state);
    expect(unit.job).not.toBeNull();
    expect(unit.job?.phase).toBe('to_dest');
    expect(unit.cargo).toEqual({ item: 'plate', qty: 2 });
    expect(unit.wait).toBe(150);
    expect(state.machines[2]!.in[0]!.reserved).toBe(2);

    state.crossingOpen = [true];
    stepMovement(tinyScenario, state, true);
    expect(unit.at).toEqual({ kind: 'edge', edge: 'e_west_east', t: 0, tEnd: 8 });
    expect(unit.wait).toBe(0);
    expect(unit.job?.path).toEqual(['e_east_dock']);
    expect(state.machines[2]!.in[0]!.reserved).toBe(2);
  });
});

describe('stepTransfers (tick step 8)', () => {
  it('starts loading at the source port and moves stock to cargo when service ends', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 10;
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_east' };
    unit.job = jobFor('pl', 2, 'to_source', []);
    state.machines[1]!.out[0]!.stock = 2;
    state.machines[1]!.out[0]!.reserved = 2;
    state.machines[2]!.in[0]!.reserved = 2;

    stepTransfers(tinyScenario, state);
    expect(unit.job?.phase).toBe('loading');
    expect(unit.job?.busyUntil).toBe(12);
    expect(state.portBusyUntil[machineIndex(tinyScenario, 'smelter_t')]).toBe(12);
    expect(unit.cargo).toBeNull();
    expect(state.machines[1]!.out[0]!.stock).toBe(2);

    state.tick = 11;
    stepTransfers(tinyScenario, state);
    expect(unit.job?.phase).toBe('loading');
    expect(unit.cargo).toBeNull();

    state.tick = 12;
    stepTransfers(tinyScenario, state);
    expect(unit.job?.phase).toBe('to_dest');
    expect(unit.job?.path).toEqual(['e_east_dock']);
    expect(unit.job?.busyUntil).toBe(0);
    expect(unit.cargo).toEqual({ item: 'plate', qty: 2 });
    expect(state.machines[1]!.out[0]!.stock).toBe(0);
    expect(state.machines[1]!.out[0]!.reserved).toBe(0);
    expect(state.machines[2]!.in[0]!.reserved).toBe(2);
  });

  it('starts unloading at the destination port, moves cargo into the buffer and clears the job', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 20;
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'n_dock' };
    unit.cargo = { item: 'plate', qty: 2 };
    unit.job = jobFor('pl', 2, 'to_dest', []);
    state.machines[2]!.in[0]!.reserved = 2;

    stepTransfers(tinyScenario, state);
    expect(unit.job?.phase).toBe('unloading');
    expect(unit.job?.busyUntil).toBe(22);
    expect(state.portBusyUntil[machineIndex(tinyScenario, 'dock_t')]).toBe(22);

    state.tick = 22;
    stepTransfers(tinyScenario, state);
    expect(unit.job).toBeNull();
    expect(unit.cargo).toBeNull();
    expect(state.machines[2]!.in[0]!.stock).toBe(2);
    expect(state.machines[2]!.in[0]!.reserved).toBe(0);
  });

  it('serializes port service and lets the next unit start when the port becomes free', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 0;
    const u1 = state.units[0]!;
    const u2 = state.units[1]!;
    u1.at = { kind: 'node', node: 'n_east' };
    u2.at = { kind: 'node', node: 'n_east' };
    u1.job = jobFor('pl', 1, 'to_source', []);
    u2.job = jobFor('pl', 1, 'to_source', []);
    state.machines[1]!.out[0]!.stock = 2;
    state.machines[1]!.out[0]!.reserved = 2;
    state.machines[2]!.in[0]!.reserved = 2;

    stepTransfers(tinyScenario, state);
    expect(u1.job?.phase).toBe('loading');
    expect(u2.job?.phase).toBe('to_source');
    expect(state.portBusyUntil[machineIndex(tinyScenario, 'smelter_t')]).toBe(2);

    state.tick = 2;
    stepTransfers(tinyScenario, state);
    expect(u1.job?.phase).toBe('to_dest');
    expect(u2.job?.phase).toBe('loading');
    expect(u2.job?.busyUntil).toBe(4);
    expect(state.portBusyUntil[machineIndex(tinyScenario, 'smelter_t')]).toBe(4);
  });
});

describe('step 5 acceptance: items reach the sink and invariants hold', () => {
  it('moves items from the smelter to the dock and exports them', () => {
    const state = createWorld(tinyScenario, 7);
    for (let t = 0; t < 2000; t++) tick(tinyScenario, state, physics, noopDecide);
    expect(state.exports).toBeGreaterThan(0);
    expect(state.tick).toBe(2000);
  });

  it('I2 and I5 hold on every tick for 2,000 ticks', () => {
    const state = createWorld(tinyScenario, 11);
    for (let t = 0; t < 2000; t++) {
      tick(tinyScenario, state, physics, noopDecide);
      const errors = [...checkI2(tinyScenario, state), ...checkI5(tinyScenario, state)];
      if (errors.length > 0) expect(errors, `tick ${t}`).toEqual([]);
    }
  });

  it('I4 conservation holds on every tick for 2,000 ticks', () => {
    const state = createWorld(tinyScenario, 13);
    const producedMinusConsumed: Record<Item, number> = {
      iron_ore: 0,
      copper_ore: 0,
      plate: 0,
      wire: 0,
      gear: 0,
      module: 0,
    };

    for (let t = 0; t < 2000; t++) {
      stepCommands(tinyScenario, state);
      const powered = stepPower(tinyScenario, state);

      const beforeMachine = itemTotals(state);
      const beforeDock = state.machines[2]!.in[0]!.stock;
      const beforeExports = state.exports;
      stepMachines(tinyScenario, state, powered);
      const afterMachine = itemTotals(state);
      for (const item of ITEMS) {
        producedMinusConsumed[item] += afterMachine[item] - beforeMachine[item];
      }
      const dockDelta = state.machines[2]!.in[0]!.stock - beforeDock;
      const exportsDelta = state.exports - beforeExports;
      expect(dockDelta + exportsDelta).toBe(0);

      stepBelts(tinyScenario, state);
      expect(itemTotals(state), `belts at tick ${t}`).toEqual(afterMachine);
      stepDispatch(tinyScenario, state);
      expect(itemTotals(state), `dispatch at tick ${t}`).toEqual(afterMachine);
      stepMovement(tinyScenario, state, false);
      expect(itemTotals(state), `movement at tick ${t}`).toEqual(afterMachine);
      stepTransfers(tinyScenario, state);
      expect(itemTotals(state), `transfers at tick ${t}`).toEqual(afterMachine);

      const totals = itemTotals(state);
      expect(totals, `conservation at tick ${t}`).toEqual(producedMinusConsumed);
      expect([...checkI2(tinyScenario, state), ...checkI5(tinyScenario, state)], `invariants at tick ${t}`).toEqual([]);
      state.tick += 1;
    }
  });
});
