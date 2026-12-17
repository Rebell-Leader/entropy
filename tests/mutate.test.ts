import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type {
  Cond,
  Decide,
  Item,
  Policy,
  Rule,
  Scenario,
  Settings,
  WorldState,
} from '../src/contracts';
import { PolicySchema } from '../src/contracts';
import { mutatePolicy, normalizePolicy } from '../src/search';
import { splitRiverScenario } from '../src/scenarios/split-river';
import {
  createWorld,
  defaultSettings,
  policyController,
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

const ITEMS: Item[] = ['iron_ore', 'copper_ore', 'plate', 'wire', 'gear', 'module'];
const PHYSICS = { aetherite: null };

const basePolicy: Policy = {
  v: 1,
  name: 'base',
  base: defaultSettings(splitRiverScenario),
  rules: [],
};

function semanticErrors(policy: Policy, scenario: Scenario): string[] {
  const errors: string[] = [];
  const laneIds = new Set(scenario.lanes.map((lane) => lane.id));
  const machineIds = new Set(scenario.machines.map((machine) => machine.id));
  const crossingIds = new Set(scenario.crossings.map((crossing) => crossing.id));

  const checkLanes = (lanes: Settings['lanes'], label: string): void => {
    const seen = new Set<string>();
    let sum = 0;
    for (const lane of lanes) {
      if (!laneIds.has(lane.lane)) errors.push(`${label}: unknown lane ${lane.lane}`);
      if (seen.has(lane.lane)) errors.push(`${label}: duplicate lane ${lane.lane}`);
      seen.add(lane.lane);
      if (!Number.isInteger(lane.weight) || lane.weight < 0 || lane.weight > 10) {
        errors.push(`${label}: bad weight ${lane.weight}`);
      }
      if (!Number.isInteger(lane.minUnits) || lane.minUnits < 0) {
        errors.push(`${label}: bad minUnits ${lane.minUnits}`);
      }
      sum += lane.minUnits;
    }
    if (sum > scenario.fleet.haulers) {
      errors.push(`${label}: minUnits sum ${sum} > fleet ${scenario.fleet.haulers}`);
    }
  };

  checkLanes(policy.base.lanes, 'base');
  const seenOrder = new Set<string>();
  for (const id of policy.base.powerOrder) {
    if (!machineIds.has(id)) errors.push(`base: unknown powerOrder ${id}`);
    if (seenOrder.has(id)) errors.push(`base: duplicate powerOrder ${id}`);
    seenOrder.add(id);
  }
  for (const id of policy.base.avoid) {
    if (!crossingIds.has(id)) errors.push(`base: unknown avoid ${id}`);
  }

  for (let r = 0; r < policy.rules.length; r++) {
    const rule = policy.rules[r]!;
    if (rule.when.length < 1 || rule.when.length > 3) errors.push(`rule${r}: bad when length`);
    if (rule.set.lanes !== undefined) {
      checkLanes(rule.set.lanes, `rule${r}.set`);
      const effective = policy.base.lanes.map((lane) => ({ ...lane }));
      for (const override of rule.set.lanes) {
        const entry = effective.find((lane) => lane.lane === override.lane);
        if (entry !== undefined) entry.minUnits = override.minUnits;
      }
      checkLanes(effective, `rule${r}.result`);
    }
    if (rule.set.powerOrder !== undefined) {
      const seen = new Set<string>();
      for (const id of rule.set.powerOrder) {
        if (!machineIds.has(id)) errors.push(`rule${r}: unknown powerOrder ${id}`);
        if (seen.has(id)) errors.push(`rule${r}: duplicate powerOrder ${id}`);
        seen.add(id);
      }
    }
    if (rule.set.avoid !== undefined) {
      for (const id of rule.set.avoid) {
        if (!crossingIds.has(id)) errors.push(`rule${r}: unknown avoid ${id}`);
      }
    }
  }
  return errors;
}

describe('mutatePolicy (WP3 step 5)', () => {
  it('returns deterministic, schema-valid, semantically valid policies and leaves input untouched', () => {
    const before = JSON.stringify(basePolicy);
    for (let seed = 1; seed <= 100; seed++) {
      const mutated = mutatePolicy(basePolicy, splitRiverScenario, seed);
      expect(PolicySchema.safeParse(mutated).success, `seed ${seed} schema`).toBe(true);
      expect(semanticErrors(mutated, splitRiverScenario), `seed ${seed} semantic`).toEqual([]);
      expect(mutatePolicy(basePolicy, splitRiverScenario, seed)).toEqual(mutated);
    }
    expect(JSON.stringify(basePolicy)).toBe(before);
  });

  it('covers both numeric and structural mutations across seeds', () => {
    const mutated = [];
    for (let seed = 1; seed <= 100; seed++) {
      mutated.push(mutatePolicy(basePolicy, splitRiverScenario, seed));
    }
    expect(mutated.some((policy) => policy.rules.length > 0)).toBe(true);
    expect(mutated.some((policy) => policy.base.avoid.length > 0)).toBe(true);
    expect(
      mutated.some((policy) => policy.base.routing === 'least_congested'),
    ).toBe(true);
    expect(
      mutated.some((policy) =>
        policy.base.lanes.some((lane) => lane.weight !== 5 || lane.minUnits !== 0),
      ),
    ).toBe(true);
    expect(
      mutated.some((policy) =>
        policy.rules.some((rule) => (rule.set.lanes?.length ?? 0) > 0),
      ),
    ).toBe(true);
  });

  it('mutates a policy that already has rules and keeps rule constraints valid', () => {
    const withRule: Policy = {
      ...basePolicy,
      rules: [
        {
          note: 'central closed',
          when: [
            { sensor: 'open.bridge_central', op: '==', value: 0 },
            { sensor: 'battery_pct', op: '>', value: 40 },
          ],
          set: {
            lanes: [{ lane: 'pl', weight: 10, minUnits: 2 }],
            backup: { enabled: true, minBatteryPct: 55 },
            avoid: ['bridge_south'],
            routing: 'least_congested',
          },
        },
      ],
    };
    for (let seed = 1; seed <= 60; seed++) {
      const mutated = mutatePolicy(withRule, splitRiverScenario, seed);
      expect(PolicySchema.safeParse(mutated).success, `seed ${seed}`).toBe(true);
      expect(semanticErrors(mutated, splitRiverScenario), `seed ${seed}`).toEqual([]);
    }
  });

  it('normalizes missing lanes, duplicate ids and over-budget minUnits', () => {
    const raw: Policy = {
      v: 1,
      name: 'raw',
      base: {
        lanes: [
          { lane: 'cu', weight: 99, minUnits: 20 },
          { lane: 'cu', weight: 2, minUnits: 0 },
          { lane: 'unknown', weight: 5, minUnits: 0 },
        ],
        powerOrder: ['dock', 'dock', 'unknown'],
        backup: { enabled: true, minBatteryPct: 250 },
        routing: 'shortest',
        avoid: ['nope', 'bridge_central'],
      },
      rules: [
        {
          note: 'x'.repeat(100),
          when: [{ sensor: 'battery_pct', op: '>=', value: 0 }],
          set: { lanes: [{ lane: 'pl', weight: 50, minUnits: 50 }] },
        },
      ],
    };
    const normalized = normalizePolicy(raw, splitRiverScenario);
    expect(PolicySchema.safeParse(normalized).success).toBe(true);
    expect(semanticErrors(normalized, splitRiverScenario)).toEqual([]);
    expect(normalized.base.lanes).toHaveLength(splitRiverScenario.lanes.length);
    expect(normalized.base.powerOrder).toEqual([
      'dock',
      ...splitRiverScenario.machines
        .map((machine) => machine.id)
        .filter((id) => id !== 'dock'),
    ]);
    expect(normalized.base.backup.minBatteryPct).toBe(100);
    expect(normalized.base.avoid).toEqual(['bridge_central']);
    expect(normalized.rules[0]!.note.length).toBe(80);
  });

  it('mutated policies run 1,200 ticks on split-river with zero faults', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const mutated = mutatePolicy(basePolicy, splitRiverScenario, seed);
      const state = createWorld(splitRiverScenario, seed);
      const decide = policyController(mutated);
      for (let t = 0; t < 1200; t++) tick(splitRiverScenario, state, PHYSICS, decide);
      expect(state.controllerFaults, `seed ${seed}`).toBe(0);
    }
  });
});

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

function invariantErrors(scenario: Scenario, state: WorldState): string[] {
  const errors: string[] = [];
  if (state.battery < 0) errors.push(`battery ${state.battery} < 0`);
  if (state.battery > scenario.power.batteryCap) errors.push('battery over cap');
  for (let e = 0; e < state.edgeLoad.length; e++) {
    if (state.edgeLoad[e]! < 0) errors.push(`edgeLoad[${e}] < 0`);
    if (state.edgeLoad[e]! > scenario.edges[e]!.capacity) errors.push(`edgeLoad[${e}] over cap`);
  }
  for (let m = 0; m < state.machines.length; m++) {
    const def = scenario.machines[m]!;
    const machine = state.machines[m]!;
    for (let b = 0; b < machine.in.length; b++) {
      const buf = machine.in[b]!;
      if (buf.stock < 0 || buf.reserved < 0) errors.push(`m${m}.in[${b}] negative`);
      if (buf.stock + buf.reserved > def.bufferCap) errors.push(`m${m}.in[${b}] over cap`);
    }
    for (let b = 0; b < machine.out.length; b++) {
      const buf = machine.out[b]!;
      if (buf.stock < 0 || buf.reserved < 0) errors.push(`m${m}.out[${b}] negative`);
      if (buf.reserved > buf.stock) errors.push(`m${m}.out[${b}] reserved > stock`);
    }
  }
  const expectedOut = state.machines.map((machine) => machine.out.map(() => 0));
  const expectedIn = state.machines.map((machine) => machine.in.map(() => 0));
  for (const unit of state.units) {
    const job = unit.job;
    if (!job) continue;
    const lane = scenario.lanes.find((entry) => entry.id === job.lane);
    if (!lane) {
      errors.push(`unit ${unit.id} unknown lane`);
      continue;
    }
    const sourceIdx = scenario.machines.findIndex((m) => m.id === lane.from);
    const destIdx = scenario.machines.findIndex((m) => m.id === lane.to);
    const outIdx = scenario.machines[sourceIdx]!.outputs.findIndex((b) => b.item === lane.item);
    const inIdx = scenario.machines[destIdx]!.inputs.findIndex((b) => b.item === lane.item);
    if (job.phase === 'to_source' || job.phase === 'loading') {
      expectedOut[sourceIdx]![outIdx] = expectedOut[sourceIdx]![outIdx]! + job.qty;
    }
    expectedIn[destIdx]![inIdx] = expectedIn[destIdx]![inIdx]! + job.qty;
  }
  for (let m = 0; m < state.machines.length; m++) {
    const machine = state.machines[m]!;
    for (let b = 0; b < machine.out.length; b++) {
      if (machine.out[b]!.reserved !== expectedOut[m]![b]!) errors.push(`m${m}.out[${b}] I5`);
    }
    for (let b = 0; b < machine.in.length; b++) {
      if (machine.in[b]!.reserved !== expectedIn[m]![b]!) errors.push(`m${m}.in[${b}] I5`);
    }
  }
  return errors;
}

function runPolicyChecked(policy: Policy, seed: number): void {
  const scenario = splitRiverScenario;
  const state = createWorld(scenario, seed);
  const decide: Decide = policyController(policy);
  const producedMinusConsumed = itemTotals(state);
  const dockIdx = scenario.machines.findIndex((machine) => machine.kind === 'dock');

  for (let t = 0; t < 1200; t++) {
    const crossingsBefore = state.crossingOpen.slice();
    stepCommands(scenario, state);
    let crossingChanged = crossingsBefore.length !== state.crossingOpen.length;
    for (let c = 0; c < crossingsBefore.length; c++) {
      if (crossingsBefore[c] !== state.crossingOpen[c]) crossingChanged = true;
    }
    stepController(scenario, state, decide);
    const powered = stepPower(scenario, state);

    const beforeMachine = itemTotals(state);
    let beforeDock = 0;
    for (const buffer of state.machines[dockIdx]!.in) beforeDock += buffer.stock;
    const beforeExports = state.exports;
    stepMachines(scenario, state, powered);
    const afterMachine = itemTotals(state);
    for (const item of ITEMS) {
      producedMinusConsumed[item] += afterMachine[item] - beforeMachine[item];
    }
    let afterDock = 0;
    for (const buffer of state.machines[dockIdx]!.in) afterDock += buffer.stock;
    if (afterDock - beforeDock + (state.exports - beforeExports) !== 0) {
      throw new Error(`dock/exports mismatch at tick ${state.tick}`);
    }

    stepBelts(scenario, state);
    stepDispatch(scenario, state);
    stepMovement(scenario, state, crossingChanged);
    stepTransfers(scenario, state);
    stepStats(scenario, state);

    const totals = itemTotals(state);
    for (const item of ITEMS) {
      if (totals[item] !== producedMinusConsumed[item]) {
        throw new Error(`conservation ${item} at tick ${state.tick}`);
      }
    }
    const errors = invariantErrors(scenario, state);
    if (errors.length > 0) throw new Error(`tick ${state.tick}: ${errors.join('; ')}`);
    if (state.controllerFaults > 0) {
      throw new Error(`controller fault at tick ${state.tick}`);
    }
    state.tick += 1;
  }
}

const laneIds = splitRiverScenario.lanes.map((lane) => lane.id);
const machineIds = splitRiverScenario.machines.map((machine) => machine.id);
const crossingIds = splitRiverScenario.crossings.map((crossing) => crossing.id);
const sensors = [
  'battery_pct',
  'is_day',
  'idle_units',
  ...splitRiverScenario.crossings.flatMap((crossing) => [
    `open.${crossing.id}`,
    `queue.${crossing.id}`,
  ]),
  ...splitRiverScenario.machines.flatMap((machine) => [
    ...machine.inputs.map((input) => `in.${machine.id}.${input.item}`),
    ...machine.outputs.map((output) => `out.${machine.id}.${output.item}`),
  ]),
];
const ops: Cond['op'][] = ['<', '<=', '>', '>=', '=='];

const laneSettingArb = fc.record({
  lane: fc.constantFrom(...laneIds),
  weight: fc.integer({ min: 0, max: 10 }),
  minUnits: fc.integer({ min: 0, max: 3 }),
});

const condArb = fc.record({
  sensor: fc.constantFrom(...sensors),
  op: fc.constantFrom(...ops),
  value: fc.integer({ min: -20, max: 120 }),
});

const partialSetArb = fc.oneof(
  fc.constant({} as Partial<Settings>),
  fc.record({
    backup: fc.record({
      enabled: fc.boolean(),
      minBatteryPct: fc.integer({ min: 0, max: 100 }),
    }),
  }),
  fc.record({ routing: fc.constantFrom('shortest', 'least_congested') }),
  fc.record({ lanes: fc.array(laneSettingArb, { maxLength: 4 }) }),
  fc.record({ avoid: fc.array(fc.constantFrom(...crossingIds), { maxLength: 3 }) }),
  fc.record({ powerOrder: fc.array(fc.constantFrom(...machineIds), { maxLength: 4 }) }),
);

const ruleArb: fc.Arbitrary<Rule> = fc.record({
  note: fc.string({ maxLength: 20 }),
  when: fc.array(condArb, { minLength: 1, maxLength: 3 }),
  set: partialSetArb,
});

const rawPolicyArb: fc.Arbitrary<Policy> = fc
  .record({
    v: fc.constant(1 as const),
    name: fc.string({ maxLength: 20 }),
    base: fc.record({
      lanes: fc.array(laneSettingArb, { maxLength: 8 }),
      powerOrder: fc.array(fc.constantFrom(...machineIds), { maxLength: 10 }),
      backup: fc.record({
        enabled: fc.boolean(),
        minBatteryPct: fc.integer({ min: 0, max: 100 }),
      }),
      routing: fc.constantFrom('shortest', 'least_congested'),
      avoid: fc.array(fc.constantFrom(...crossingIds), { maxLength: 3 }),
    }),
    rules: fc.array(ruleArb, { maxLength: 6 }),
  })
  .map((raw) => normalizePolicy(raw as unknown as Policy, splitRiverScenario));

describe('I9: random valid policies never break the sim (docs/04 §5)', () => {
  it('runs 1,200 ticks with zero faults and keeps I1–I5', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        rawPolicyArb,
        (seed, policy) => {
          if (!PolicySchema.safeParse(policy).success) {
            throw new Error('normalized policy failed schema');
          }
          const semantic = semanticErrors(policy, splitRiverScenario);
          if (semantic.length > 0) throw new Error(semantic.join('; '));
          runPolicyChecked(policy, seed);
        },
      ),
      { numRuns: 10 },
    );
  });
});
