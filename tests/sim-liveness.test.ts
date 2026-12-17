import { describe, expect, it } from 'vitest';
import type { Decide, Item, Scenario, WorldState } from '../src/contracts';
import {
  createWorld,
  fork,
  stepBelts,
  stepCommands,
  stepController,
  stepDispatch,
  stepMachines,
  stepMovement,
  stepPower,
  stepStats,
  stepTransfers,
  tick,
} from '../src/sim';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };
const noopDecide: Decide = () => ({});
const ITEMS: Item[] = ['iron_ore', 'copper_ore', 'plate', 'wire', 'gear', 'module'];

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

function checkI1(state: WorldState): string[] {
  const errors: string[] = [];
  if (state.battery < 0) errors.push(`battery ${state.battery} < 0`);
  for (let e = 0; e < state.edgeLoad.length; e++) {
    if (state.edgeLoad[e]! < 0) errors.push(`edgeLoad[${e}] ${state.edgeLoad[e]} < 0`);
  }
  for (let m = 0; m < state.machines.length; m++) {
    const machine = state.machines[m]!;
    for (let b = 0; b < machine.in.length; b++) {
      const buf = machine.in[b]!;
      if (buf.stock < 0) errors.push(`m${m}.in[${b}].stock ${buf.stock} < 0`);
      if (buf.reserved < 0) errors.push(`m${m}.in[${b}].reserved ${buf.reserved} < 0`);
    }
    for (let b = 0; b < machine.out.length; b++) {
      const buf = machine.out[b]!;
      if (buf.stock < 0) errors.push(`m${m}.out[${b}].stock ${buf.stock} < 0`);
      if (buf.reserved < 0) errors.push(`m${m}.out[${b}].reserved ${buf.reserved} < 0`);
    }
  }
  return errors;
}

function checkI2(scenario: Scenario, state: WorldState): string[] {
  const errors: string[] = [];
  for (let m = 0; m < state.machines.length; m++) {
    const def = scenario.machines[m]!;
    const machine = state.machines[m]!;
    for (let b = 0; b < machine.out.length; b++) {
      const buf = machine.out[b]!;
      if (buf.reserved > buf.stock) {
        errors.push(`m${m}.out[${b}].reserved ${buf.reserved} > stock ${buf.stock}`);
      }
    }
    for (let b = 0; b < machine.in.length; b++) {
      const buf = machine.in[b]!;
      if (buf.stock + buf.reserved > def.bufferCap) {
        errors.push(`m${m}.in[${b}] stock+reserved ${buf.stock + buf.reserved} > cap ${def.bufferCap}`);
      }
    }
  }
  return errors;
}

function checkI3(scenario: Scenario, state: WorldState): string[] {
  const errors: string[] = [];
  if (state.battery > scenario.power.batteryCap) {
    errors.push(`battery ${state.battery} > cap ${scenario.power.batteryCap}`);
  }
  for (let e = 0; e < scenario.edges.length; e++) {
    const load = state.edgeLoad[e]!;
    const cap = scenario.edges[e]!.capacity;
    if (load > cap) errors.push(`edgeLoad[${e}] ${load} > cap ${cap}`);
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
    const sourceIdx = scenario.machines.findIndex((m) => m.id === lane.from);
    const destIdx = scenario.machines.findIndex((m) => m.id === lane.to);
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
    }
    expectedIn[destIdx]![inIdx] = expectedIn[destIdx]![inIdx]! + job.qty;
  }
  for (let m = 0; m < state.machines.length; m++) {
    const machine = state.machines[m]!;
    for (let b = 0; b < machine.out.length; b++) {
      const actual = machine.out[b]!.reserved;
      const expected = expectedOut[m]![b]!;
      if (actual !== expected) errors.push(`m${m}.out[${b}].reserved ${actual} != expected ${expected}`);
    }
    for (let b = 0; b < machine.in.length; b++) {
      const actual = machine.in[b]!.reserved;
      const expected = expectedIn[m]![b]!;
      if (actual !== expected) errors.push(`m${m}.in[${b}].reserved ${actual} != expected ${expected}`);
    }
  }
  return errors;
}

function checkI10(state: WorldState): string[] {
  const errors: string[] = [];
  for (const unit of state.units) {
    if (unit.cargo !== null && unit.job === null) {
      errors.push(`unit ${unit.id} has cargo without a job`);
    }
  }
  return errors;
}

function dockIndex(scenario: Scenario): number {
  return scenario.machines.findIndex((machine) => machine.kind === 'dock');
}

function dockStock(state: WorldState, dockIdx: number): number {
  let total = 0;
  for (const buffer of state.machines[dockIdx]!.in) total += buffer.stock;
  return total;
}

/** One tick with per-step I1–I5 and I10 checks (mirrors tick() step order). */
function checkedTick(
  scenario: Scenario,
  state: WorldState,
  producedMinusConsumed: Record<Item, number>,
): void {
  const crossingsBefore = state.crossingOpen.slice();
  stepCommands(scenario, state);
  let crossingChanged = crossingsBefore.length !== state.crossingOpen.length;
  for (let c = 0; c < crossingsBefore.length; c++) {
    if (crossingsBefore[c] !== state.crossingOpen[c]) crossingChanged = true;
  }
  stepController(scenario, state, noopDecide);
  const powered = stepPower(scenario, state);

  const beforeMachine = itemTotals(state);
  const dockIdx = dockIndex(scenario);
  const beforeDock = dockStock(state, dockIdx);
  const beforeExports = state.exports;
  stepMachines(scenario, state, powered);
  const afterMachine = itemTotals(state);
  for (const item of ITEMS) {
    producedMinusConsumed[item] += afterMachine[item] - beforeMachine[item];
  }
  const dockDelta = dockStock(state, dockIdx) - beforeDock;
  const exportsDelta = state.exports - beforeExports;
  if (dockDelta + exportsDelta !== 0) {
    throw new Error(`dock/exports mismatch at tick ${state.tick}`);
  }

  stepBelts(scenario, state);
  if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
    throw new Error(`belts changed inventory at tick ${state.tick}`);
  }
  stepDispatch(scenario, state);
  if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
    throw new Error(`dispatch changed inventory at tick ${state.tick}`);
  }
  stepMovement(scenario, state, crossingChanged);
  if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
    throw new Error(`movement changed inventory at tick ${state.tick}`);
  }
  stepTransfers(scenario, state);
  if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
    throw new Error(`transfers changed inventory at tick ${state.tick}`);
  }
  stepStats(scenario, state);

  const totals = itemTotals(state);
  for (const item of ITEMS) {
    if (totals[item] !== producedMinusConsumed[item]) {
      throw new Error(
        `conservation ${item} at tick ${state.tick}: ${totals[item]} != ${producedMinusConsumed[item]}`,
      );
    }
  }
  const invariantErrors = [
    ...checkI1(state),
    ...checkI2(scenario, state),
    ...checkI3(scenario, state),
    ...checkI5(scenario, state),
    ...checkI10(state),
  ];
  if (invariantErrors.length > 0) {
    throw new Error(`invariants at tick ${state.tick}: ${invariantErrors.join('; ')}`);
  }
  state.tick += 1;
}

function queueCloseAll(scenario: Scenario, state: WorldState, durationTicks: number): void {
  const effectiveTick = state.tick + 1;
  for (let c = 0; c < scenario.crossings.length; c++) {
    const crossing = scenario.crossings[c]!;
    const id = `close_${c}`;
    state.seenCommandIds.push(id);
    state.pending.push({
      envelope: {
        id,
        expectedRevision: null,
        cmd: { kind: 'close_crossing', target: crossing.id, durationTicks },
      },
      effectiveTick,
    });
  }
}

function runChecked(
  scenario: Scenario,
  state: WorldState,
  ticks: number,
  producedMinusConsumed: Record<Item, number>,
  track?: { ids: Set<number>; delivered: Set<number> },
): void {
  for (let t = 0; t < ticks; t++) {
    checkedTick(scenario, state, producedMinusConsumed);
    if (track) {
      for (const unit of state.units) {
        if (track.ids.has(unit.id) && unit.cargo === null) track.delivered.add(unit.id);
      }
    }
  }
}

describe('liveness through full crossing closures (WP1 review steer)', () => {
  it('split-river: loaded units deliver after reopening and exports recover to at least 80% of undisturbed', () => {
    const warm = buildSplitRiverWarmStart(1);
    const crossingEdges = new Set(splitRiverScenario.crossings.flatMap((c) => c.edges));
    const loaded = warm.units.filter((unit) => unit.cargo !== null && unit.job !== null);
    expect(loaded.length).toBeGreaterThan(0);
    const loadedNeedingCrossing = loaded.filter(
      (unit) =>
        unit.job!.phase === 'to_dest' && unit.job!.path.some((edge) => crossingEdges.has(edge)),
    );
    expect(loadedNeedingCrossing.length).toBeGreaterThan(0);
    const trackedIds = new Set(loaded.map((unit) => unit.id));

    // Undisturbed reference over the same tick windows.
    const reference = fork(warm);
    for (let t = 0; t < 301; t++) tick(splitRiverScenario, reference, physics, noopDecide);
    for (let t = 0; t < 600; t++) tick(splitRiverScenario, reference, physics, noopDecide);
    const refStart = reference.exports;
    for (let t = 0; t < 600; t++) tick(splitRiverScenario, reference, physics, noopDecide);
    const referenceExports = reference.exports - refStart;

    // Disturbed: all crossings closed for 300 ticks.
    const state = fork(warm);
    queueCloseAll(splitRiverScenario, state, 300);
    const producedMinusConsumed = itemTotals(state);
    runChecked(splitRiverScenario, state, 301, producedMinusConsumed);
    expect(state.crossingOpen.every((open) => !open)).toBe(true);

    const disturbedStart = state.exports;
    const track = { ids: trackedIds, delivered: new Set<number>() };
    runChecked(splitRiverScenario, state, 600, producedMinusConsumed, track);
    const resumedExports = state.exports - disturbedStart;

    expect(track.delivered).toEqual(trackedIds);
    for (const unit of state.units) expect(unit.wait, `unit ${unit.id} wait`).toBeLessThan(100);
    expect(resumedExports).toBeGreaterThan(0);

    const steadyStart = state.exports;
    runChecked(splitRiverScenario, state, 600, producedMinusConsumed);
    const steadyExports = state.exports - steadyStart;
    expect(steadyExports * 5).toBeGreaterThanOrEqual(referenceExports * 4);
  });

  it('tiny: a loaded unit on the west bank delivers after reopening and exports stay at least 80%', () => {
    const base = createWorld(tinyScenario, 1);
    let found: WorldState['units'][number] | null = null;
    for (let t = 0; t < 400 && found === null; t++) {
      tick(tinyScenario, base, physics, noopDecide);
      found =
        base.units.find(
          (unit) => unit.cargo !== null && unit.job !== null && unit.job.phase === 'to_dest',
        ) ?? null;
    }
    expect(found).not.toBeNull();
    found!.at = { kind: 'node', node: 'n_west' };
    found!.job!.path = [];
    const trackedId = found!.id;

    const reference = fork(base);
    for (let t = 0; t < 301; t++) tick(tinyScenario, reference, physics, noopDecide);
    const refStart = reference.exports;
    for (let t = 0; t < 600; t++) tick(tinyScenario, reference, physics, noopDecide);
    const referenceExports = reference.exports - refStart;

    const state = fork(base);
    queueCloseAll(tinyScenario, state, 300);
    const producedMinusConsumed = itemTotals(state);
    runChecked(tinyScenario, state, 301, producedMinusConsumed);
    expect(state.crossingOpen.every((open) => !open)).toBe(true);

    const disturbedStart = state.exports;
    const track = { ids: new Set([trackedId]), delivered: new Set<number>() };
    runChecked(tinyScenario, state, 600, producedMinusConsumed, track);
    const disturbedExports = state.exports - disturbedStart;

    expect(track.delivered.has(trackedId)).toBe(true);
    for (const unit of state.units) expect(unit.wait, `unit ${unit.id} wait`).toBeLessThan(100);
    expect(disturbedExports * 5).toBeGreaterThanOrEqual(referenceExports * 4);
  });
});
