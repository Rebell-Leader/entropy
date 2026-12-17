import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type { Envelope, Item, PlayerCommand, Scenario, WorldState } from '../src/contracts';
import {
  applyCommand,
  createWorld,
  fork,
  hash,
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
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };
const noopDecide = () => ({});
const ITEMS: Item[] = ['iron_ore', 'copper_ore', 'plate', 'wire', 'gear', 'module'];

const arbCommand: fc.Arbitrary<PlayerCommand> = fc.oneof(
  fc.record({
    kind: fc.constant('close_crossing' as const),
    target: fc.constant('bridge_tiny'),
    durationTicks: fc.integer({ min: 100, max: 1800 }),
  }),
  fc.record({
    kind: fc.constant('cut_power' as const),
    source: fc.constantFrom('solar' as const, 'firm' as const),
    pct: fc.integer({ min: 10, max: 100 }),
    durationTicks: fc.integer({ min: 1, max: 400 }),
  }),
  fc.record({
    kind: fc.constant('slow_machine' as const),
    target: fc.constantFrom('mine_t', 'smelter_t', 'dock_t'),
    factor: fc.integer({ min: 2, max: 4 }),
    durationTicks: fc.integer({ min: 1, max: 400 }),
  }),
  fc.record({
    kind: fc.constant('slow_loaded_units' as const),
    factor: fc.integer({ min: 2, max: 4 }),
    durationTicks: fc.integer({ min: 1, max: 400 }),
  }),
  fc.record({
    kind: fc.constant('add_units' as const),
    count: fc.integer({ min: 1, max: 6 }),
  }),
);

interface Scheduled {
  tick: number;
  envelope: Envelope;
}

function schedule(commands: PlayerCommand[]): Scheduled[] {
  return commands.map((cmd, i) => ({
    tick: i * 300,
    envelope: { id: `cmd_${i}`, expectedRevision: null, cmd },
  }));
}

function applyScheduled(state: WorldState, scheduled: Scheduled[], cursor: { index: number }): void {
  while (cursor.index < scheduled.length && scheduled[cursor.index]!.tick === state.tick) {
    applyCommand(tinyScenario, state, scheduled[cursor.index]!.envelope);
    cursor.index += 1;
  }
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

function checkI10(state: WorldState): string[] {
  const errors: string[] = [];
  for (let i = 0; i < state.units.length; i++) {
    const unit = state.units[i]!;
    if (unit.cargo !== null && unit.job === null) {
      errors.push(`unit ${unit.id} has cargo without a job`);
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

function runAndCheck(
  seed: number,
  commands: PlayerCommand[],
  ticks: number,
  check: (state: WorldState) => string[],
): void {
  const state = createWorld(tinyScenario, seed);
  const scheduled = schedule(commands);
  const cursor = { index: 0 };
  for (let t = 0; t < ticks; t++) {
    applyScheduled(state, scheduled, cursor);
    tick(tinyScenario, state, physics, noopDecide);
    const errors = check(state);
    if (errors.length > 0) throw new Error(`tick ${state.tick}: ${errors.join('; ')}`);
  }
}

describe('property tests I1–I8 (docs/04 §5)', () => {
  it('I1: every stock, reserved, battery and edgeLoad is >= 0', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(arbCommand, { minLength: 1, maxLength: 2 }),
        (seed, commands) => {
          runAndCheck(seed, commands, 360, (state) => checkI1(state));
        },
      ),
      { numRuns: 15 },
    );
  });

  it('I2: out reserved <= stock and in stock + reserved <= cap', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(arbCommand, { minLength: 1, maxLength: 2 }),
        (seed, commands) => {
          runAndCheck(seed, commands, 360, (state) => checkI2(tinyScenario, state));
        },
      ),
      { numRuns: 15 },
    );
  });

  it('I3: battery <= batteryCap and edgeLoad <= capacity', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(arbCommand, { minLength: 1, maxLength: 2 }),
        (seed, commands) => {
          runAndCheck(seed, commands, 360, (state) => checkI3(tinyScenario, state));
        },
      ),
      { numRuns: 15 },
    );
  });

  it('I4: conservation per item and exports equal dock consumption', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        arbCommand,
        (seed, command) => {
          const state = createWorld(tinyScenario, seed);
          const scheduled = schedule([command]);
          const cursor = { index: 0 };
          const producedMinusConsumed: Record<Item, number> = {
            iron_ore: 0,
            copper_ore: 0,
            plate: 0,
            wire: 0,
            gear: 0,
            module: 0,
          };

          for (let t = 0; t < 140; t++) {
            applyScheduled(state, scheduled, cursor);
            const crossingsBefore = state.crossingOpen.slice();
            stepCommands(tinyScenario, state);
            let crossingChanged = false;
            for (let c = 0; c < crossingsBefore.length; c++) {
              if (crossingsBefore[c] !== state.crossingOpen[c]) crossingChanged = true;
            }
            stepController(tinyScenario, state, noopDecide);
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
            if (dockDelta + exportsDelta !== 0) {
              throw new Error(`dock/exports mismatch at tick ${state.tick}`);
            }

            stepBelts(tinyScenario, state);
            if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
              throw new Error(`belts changed inventory at tick ${state.tick}`);
            }
            stepDispatch(tinyScenario, state);
            if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
              throw new Error(`dispatch changed inventory at tick ${state.tick}`);
            }
            stepMovement(tinyScenario, state, crossingChanged);
            if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
              throw new Error(`movement changed inventory at tick ${state.tick}`);
            }
            stepTransfers(tinyScenario, state);
            if (JSON.stringify(itemTotals(state)) !== JSON.stringify(afterMachine)) {
              throw new Error(`transfers changed inventory at tick ${state.tick}`);
            }
            stepStats(tinyScenario, state);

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
              ...checkI2(tinyScenario, state),
              ...checkI3(tinyScenario, state),
              ...checkI5(tinyScenario, state),
              ...checkI10(state),
            ];
            if (invariantErrors.length > 0) {
              throw new Error(`invariants at tick ${state.tick}: ${invariantErrors.join('; ')}`);
            }
            state.tick += 1;
          }
        },
      ),
      { numRuns: 12 },
    );
  });

  it('I5: sum of reservations equals what active jobs hold', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(arbCommand, { minLength: 1, maxLength: 2 }),
        (seed, commands) => {
          runAndCheck(seed, commands, 360, (state) => checkI5(tinyScenario, state));
        },
      ),
      { numRuns: 15 },
    );
  });

  it('I10: no unit ever holds cargo without a job', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(arbCommand, { minLength: 1, maxLength: 3 }),
        (seed, commands) => {
          runAndCheck(seed, commands, 420, (state) => checkI10(state));
        },
      ),
      { numRuns: 20 },
    );
  });

  it('I6: same scenario and command log give the same hash at every checkpoint', async () => {
    const checkpointHashes = (seed: number, commands: PlayerCommand[], ticks: number): string[] => {
      const state = createWorld(tinyScenario, seed);
      const scheduled = schedule(commands);
      const cursor = { index: 0 };
      const hashes: string[] = [hash(state)];
      for (let t = 1; t <= ticks; t++) {
        applyScheduled(state, scheduled, cursor);
        tick(tinyScenario, state, physics, noopDecide);
        if (t % 100 === 0) hashes.push(hash(state));
      }
      return hashes;
    };

    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(arbCommand, { minLength: 1, maxLength: 2 }),
        (seed, commands) => {
          const first = checkpointHashes(seed, commands, 360);
          const second = checkpointHashes(seed, commands, 360);
          return first.length === second.length && first.every((value, i) => value === second[i]);
        },
      ),
      { numRuns: 10 },
    );
  });

  it('I7: fork(state) then ticking the fork leaves the parent hash unchanged', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 1, max: 60 }),
        (seed, warmTicks, forkTicks) => {
          const parent = createWorld(tinyScenario, seed);
          for (let t = 0; t < warmTicks; t++) tick(tinyScenario, parent, physics, noopDecide);
          const before = hash(parent);
          const child = fork(parent);
          for (let t = 0; t < forkTicks; t++) tick(tinyScenario, child, physics, noopDecide);
          return hash(parent) === before && child.tick === warmTicks + forkTicks;
        },
      ),
      { numRuns: 20 },
    );
  });

  it('I8: a rejected command changes nothing', async () => {
    type RejectReason = 'duplicate_id' | 'stale_revision' | 'invalid_target' | 'out_of_bounds' | 'cooldown';
    const reasons: RejectReason[] = [
      'duplicate_id',
      'stale_revision',
      'invalid_target',
      'out_of_bounds',
      'cooldown',
    ];

    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 0, max: 20 }),
        fc.constantFrom(...reasons),
        fc.integer({ min: 0, max: 2 }),
        (seed, warmTicks, reason, variant) => {
          const state = createWorld(tinyScenario, seed);
          for (let t = 0; t < warmTicks; t++) tick(tinyScenario, state, physics, noopDecide);

          let rejected: Envelope;
          if (reason === 'duplicate_id') {
            applyCommand(tinyScenario, state, {
              id: 'dup',
              expectedRevision: null,
              cmd: { kind: 'add_units', count: 1 },
            });
            rejected = {
              id: 'dup',
              expectedRevision: null,
              cmd: { kind: 'add_units', count: 2 },
            };
          } else if (reason === 'stale_revision') {
            rejected = {
              id: 'stale',
              expectedRevision: state.revision + 1,
              cmd: { kind: 'add_units', count: 1 },
            };
          } else if (reason === 'invalid_target') {
            rejected = {
              id: 'bad_target',
              expectedRevision: null,
              cmd: {
                kind: 'close_crossing',
                target: variant === 0 ? 'nope' : variant === 1 ? 'bridge_tiny' : 'nope',
                durationTicks: variant === 1 ? 100 : 200,
              },
            };
            if (variant === 1) {
              rejected = {
                id: 'bad_target',
                expectedRevision: null,
                cmd: { kind: 'slow_machine', target: 'nope', factor: 2, durationTicks: 100 },
              };
            }
          } else if (reason === 'out_of_bounds') {
            rejected = {
              id: 'oob',
              expectedRevision: null,
              cmd:
                variant === 0
                  ? { kind: 'add_units', count: 0 }
                  : variant === 1
                    ? { kind: 'close_crossing', target: 'bridge_tiny', durationTicks: 99 }
                    : { kind: 'cut_power', source: 'solar', pct: 9, durationTicks: 100 },
            };
          } else {
            applyCommand(tinyScenario, state, {
              id: 'first',
              expectedRevision: null,
              cmd: { kind: 'add_units', count: 1 },
            });
            rejected = {
              id: 'second',
              expectedRevision: null,
              cmd: { kind: 'add_units', count: 1 },
            };
          }

          const before = hash(state);
          const result = applyCommand(tinyScenario, state, rejected);
          if (result.ok) return false;
          return result.reason === reason && hash(state) === before;
        },
      ),
      { numRuns: 25 },
    );
  });
});
