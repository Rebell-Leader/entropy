import { describe, expect, it } from 'vitest';
import type { Cond, Obs, Policy, Scenario, Settings, UnitState, WorldState } from '../src/contracts';
import {
  createWorld,
  defaultSettings,
  hash,
  observe,
  policyController,
  stepController,
  tick,
} from '../src/sim';
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };

const twoLaneScenario: Scenario = {
  ...tinyScenario,
  id: 'tiny_two_lanes_ctrl',
  lanes: [
    { id: 'pl', item: 'plate', from: 'smelter_t', to: 'dock_t' },
    { id: 'pl2', item: 'plate', from: 'smelter_t', to: 'dock_t' },
  ],
};

/** A lane whose source sits west of the river, so its route needs the bridge. */
const westLaneScenario: Scenario = {
  ...tinyScenario,
  id: 'tiny_west_lane_ctrl',
  lanes: [{ id: 'pl', item: 'iron_ore', from: 'mine_t', to: 'smelter_t' }],
};

function makeUnit(id: number, at: UnitState['at'], job: UnitState['job']): UnitState {
  return { id, at, cargo: null, job, wait: 0 };
}

function jobWith(path: string[]): NonNullable<UnitState['job']> {
  return { lane: 'pl', qty: 1, phase: 'to_source', path, busyUntil: 0 };
}

function obsFixture(overrides: Partial<Obs> = {}): Obs {
  return {
    tick: 100,
    isDay: true,
    ticksToDusk: 20,
    ticksToDawn: 0,
    batteryPct: 50,
    fleet: 2,
    idleUnits: 1,
    crossings: { bridge_tiny: { open: true, queue: 0, reopensIn: 0 } },
    machines: {
      mine_t: { status: 'running', enabled: true, in: {}, out: { iron_ore: 4 } },
      smelter_t: { status: 'starved', enabled: true, in: { iron_ore: 2 }, out: { plate: 0 } },
      dock_t: { status: 'starved', enabled: true, in: { plate: 0 }, out: {} },
    },
    lanes: { pl: { units: 1, ready: 2, travelTicks: 8 } },
    effects: [],
    last: defaultSettings(tinyScenario),
    ...overrides,
  };
}

/** Checkpoint hashes (docs/03 §2: every 100 ticks) for one decide function. */
function checkpointHashes(decide: (obs: Obs) => unknown, ticks: number): string[] {
  const state = createWorld(tinyScenario, 3);
  const hashes = [hash(state)];
  for (let t = 1; t <= ticks; t++) {
    tick(tinyScenario, state, physics, decide);
    if (t % 100 === 0) hashes.push(hash(state));
  }
  return hashes;
}

describe('observe', () => {
  it('exposes state scalars, machines, lanes and effects', () => {
    const state = createWorld(tinyScenario, 9);
    for (let t = 0; t < 25; t++) tick(tinyScenario, state, physics, () => ({}));
    const obs = observe(tinyScenario, state);

    expect(obs.tick).toBe(25);
    expect(obs.fleet).toBe(2);
    expect(obs.batteryPct).toBe(Math.floor((state.battery * 100) / tinyScenario.power.batteryCap));
    expect(obs.effects).toEqual([]);

    expect(Object.keys(obs.machines)).toEqual(['mine_t', 'smelter_t', 'dock_t']);
    expect(obs.machines.smelter_t!.status).toBe(state.machines[1]!.status);
    expect(obs.machines.smelter_t!.in).toEqual({ iron_ore: state.machines[1]!.in[0]!.stock });
    expect(obs.machines.smelter_t!.out).toEqual({ plate: state.machines[1]!.out[0]!.stock });
    expect(obs.machines.dock_t!.out).toEqual({});

    expect(Object.keys(obs.lanes)).toEqual(['pl']);
    expect(obs.lanes.pl!.units).toBe(
      state.units.filter((u) => u.job !== null && u.job.lane === 'pl').length,
    );
    expect(obs.last).toEqual(state.settings);
  });

  it('counts idle units as those with no job and no cargo', () => {
    const state = createWorld(tinyScenario, 9);
    state.units = [
      makeUnit(1, { kind: 'node', node: 'n_east' }, jobWith(['e_east_dock'])),
      makeUnit(2, { kind: 'node', node: 'n_east' }, null),
    ];
    const obs = observe(tinyScenario, state);
    expect(obs.idleUnits).toBe(1);
  });

  it('orders every record in scenario order, including buffer items', () => {
    const state = createWorld(tinyScenario, 9);
    const obs = observe(tinyScenario, state);
    expect(Object.keys(obs.crossings)).toEqual(['bridge_tiny']);
    expect(Object.keys(obs.machines)).toEqual(tinyScenario.machines.map((m) => m.id));
    expect(Object.keys(obs.lanes)).toEqual(tinyScenario.lanes.map((l) => l.id));
    expect(Object.keys(obs.machines.smelter_t!.in)).toEqual(['iron_ore']);
    expect(Object.keys(obs.machines.smelter_t!.out)).toEqual(['plate']);
  });

  it('is deeply frozen and decoupled from the world state', () => {
    const state = createWorld(tinyScenario, 9);
    state.settings.lanes[0]!.weight = 7;
    const obs = observe(tinyScenario, state);

    const frozenPaths: string[] = [];
    function walk(value: unknown, path: string): void {
      if (value === null || typeof value !== 'object') return;
      if (!Object.isFrozen(value)) frozenPaths.push(path);
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) walk(value[i], `${path}[${i}]`);
        return;
      }
      for (const key of Object.keys(value)) walk((value as Record<string, unknown>)[key], `${path}.${key}`);
    }
    walk(obs, 'obs');
    expect(frozenPaths).toEqual([]);

    expect(obs.last).not.toBe(state.settings);
    expect(obs.last.lanes[0]!.weight).toBe(7);
    state.settings.lanes[0]!.weight = 9;
    expect(obs.last.lanes[0]!.weight).toBe(7);
  });

  it('computes the day phase: ticksToDusk and ticksToDawn', () => {
    const cases: { tick: number; isDay: boolean; dusk: number; dawn: number }[] = [
      { tick: 0, isDay: true, dusk: 120, dawn: 0 },
      { tick: 119, isDay: true, dusk: 1, dawn: 0 },
      { tick: 120, isDay: false, dusk: 0, dawn: 80 },
      { tick: 199, isDay: false, dusk: 0, dawn: 1 },
    ];
    for (const c of cases) {
      const state = createWorld(tinyScenario, 9);
      state.tick = c.tick;
      const obs = observe(tinyScenario, state);
      expect(obs.isDay).toBe(c.isDay);
      expect(obs.ticksToDusk).toBe(c.dusk);
      expect(obs.ticksToDawn).toBe(c.dawn);
    }
  });

  it('crossings: queue counts units waiting at the head, reopensIn tracks the effect', () => {
    const state = createWorld(tinyScenario, 9);
    state.tick = 100;
    state.units = [
      makeUnit(1, { kind: 'node', node: 'n_west' }, jobWith(['e_west_east'])),
      makeUnit(2, { kind: 'node', node: 'n_east' }, jobWith(['e_east_dock'])),
      makeUnit(3, { kind: 'edge', edge: 'e_west_east', t: 1, tEnd: 8 }, jobWith([])),
      makeUnit(4, { kind: 'node', node: 'n_west' }, null),
    ];

    let obs = observe(tinyScenario, state);
    expect(obs.crossings.bridge_tiny!.open).toBe(true);
    expect(obs.crossings.bridge_tiny!.queue).toBe(1);
    expect(obs.crossings.bridge_tiny!.reopensIn).toBe(0);

    state.effects.push({
      id: 'cmd1',
      kind: 'close_crossing',
      target: 'bridge_tiny',
      value: 1,
      untilTick: 150,
    });
    state.crossingOpen[0] = false;
    obs = observe(tinyScenario, state);
    expect(obs.crossings.bridge_tiny!.open).toBe(false);
    expect(obs.crossings.bridge_tiny!.reopensIn).toBe(50);
  });

  it('lanes: ready is the eligible qty clamped at zero, travelTicks is the open shortest path', () => {
    const state = createWorld(tinyScenario, 9);
    state.machines[1]!.out[0]!.stock = 5;
    state.machines[1]!.out[0]!.reserved = 2;
    state.machines[2]!.in[0]!.stock = 3;
    state.machines[2]!.in[0]!.reserved = 1;
    const obs = observe(tinyScenario, state);
    // min(cargoCap 4, 5 - 2, 12 - 3 - 1)
    expect(obs.lanes.pl!.ready).toBe(3);

    state.machines[1]!.out[0]!.stock = 1;
    state.machines[1]!.out[0]!.reserved = 2;
    expect(observe(tinyScenario, state).lanes.pl!.ready).toBe(0);

    const westState = createWorld(westLaneScenario, 9);
    expect(observe(westLaneScenario, westState).lanes.pl!.travelTicks).toBe(16);
    westState.crossingOpen[0] = false;
    expect(observe(westLaneScenario, westState).lanes.pl!.travelTicks).toBe(-1);
  });

  it('effects: remaining ticks in state order', () => {
    const state = createWorld(tinyScenario, 9);
    state.tick = 100;
    state.effects.push(
      { id: 'a', kind: 'cut_power', target: 'solar', value: 50, untilTick: 140 },
      { id: 'b', kind: 'slow_loaded_units', target: null, value: 2, untilTick: 205 },
    );
    const obs = observe(tinyScenario, state);
    expect(obs.effects).toEqual([
      { kind: 'cut_power', target: 'solar', remainingTicks: 40 },
      { kind: 'slow_loaded_units', target: null, remainingTicks: 105 },
    ]);
  });

  it('last reports the settings currently in force', () => {
    const state = createWorld(tinyScenario, 9);
    state.settings.routing = 'least_congested';
    state.settings.backup = { enabled: true, minBatteryPct: 40 };
    const obs = observe(tinyScenario, state);
    expect(obs.last).toEqual(state.settings);
  });
});

describe('stepController', () => {
  it('runs the decide hook only when tick % 10 == 0', () => {
    const state = createWorld(tinyScenario, 9);
    let calls = 0;
    for (let t = 0; t < 25; t++) tick(tinyScenario, state, physics, () => (calls += 1, {}));
    expect(calls).toBe(3); // ticks 0, 10, 20
    expect(state.controllerFaults).toBe(0);
    expect(state.settings).toEqual(defaultSettings(tinyScenario));
  });

  it('does not call decide off cadence and does not touch settings', () => {
    const state = createWorld(tinyScenario, 9);
    state.tick = 5;
    let calls = 0;
    stepController(tinyScenario, state, () => (calls += 1, {}));
    expect(calls).toBe(0);
    expect(state.settings).toEqual(defaultSettings(tinyScenario));
    expect(state.controllerFaults).toBe(0);
  });

  it('stores a full valid result, normalized', () => {
    const state = createWorld(twoLaneScenario, 9);
    stepController(twoLaneScenario, state, () => ({
      routing: 'least_congested',
      lanes: [
        { lane: 'pl2', weight: 2, minUnits: 1 },
        { lane: 'pl', weight: 8, minUnits: 0 },
      ],
      powerOrder: ['dock_t'],
      avoid: ['bridge_tiny'],
      backup: { enabled: true, minBatteryPct: 40 },
    }));

    expect(state.settings).toEqual({
      lanes: [
        { lane: 'pl', weight: 8, minUnits: 0 },
        { lane: 'pl2', weight: 2, minUnits: 1 },
      ],
      powerOrder: ['dock_t', 'mine_t', 'smelter_t'],
      backup: { enabled: true, minBatteryPct: 40 },
      routing: 'least_congested',
      avoid: ['bridge_tiny'],
    } satisfies Settings);
    expect(state.controllerFaults).toBe(0);
  });

  it('merges a partial result over the scenario defaults', () => {
    const state = createWorld(twoLaneScenario, 9);
    stepController(twoLaneScenario, state, () => ({
      lanes: [{ lane: 'pl2', weight: 2, minUnits: 1 }],
    }));

    expect(state.settings).toEqual({
      lanes: [
        { lane: 'pl', weight: 5, minUnits: 0 },
        { lane: 'pl2', weight: 2, minUnits: 1 },
      ],
      powerOrder: ['mine_t', 'smelter_t', 'dock_t'],
      backup: { enabled: false, minBatteryPct: 0 },
      routing: 'shortest',
      avoid: [],
    } satisfies Settings);
  });

  it('a throwing decide leaves settings unchanged and counts a fault', () => {
    const state = createWorld(tinyScenario, 9);
    state.settings.lanes[0]!.weight = 7;

    stepController(tinyScenario, state, () => {
      throw new Error('boom');
    });

    expect(state.controllerFaults).toBe(1);
    expect(state.settings.lanes[0]!.weight).toBe(7);
    expect(state.settings).toEqual({
      ...defaultSettings(tinyScenario),
      lanes: [{ lane: 'pl', weight: 7, minUnits: 0 }],
    });
  });

  it('counts non-object results as faults', () => {
    for (const result of [null, 42, 'settings', [1, 2], () => ({}), true]) {
      const state = createWorld(tinyScenario, 9);
      state.settings.lanes[0]!.weight = 7;
      stepController(tinyScenario, state, () => result);
      expect(state.controllerFaults).toBe(1);
      expect(state.settings.lanes[0]!.weight).toBe(7);
    }
  });

  it('counts schema- and semantically-invalid results as faults', () => {
    const invalid: unknown[] = [
      { routing: 'shortest', boost: 1 },
      { lanes: 'pl' },
      { lanes: [{ lane: 'pl', weight: 5.5, minUnits: 0 }] },
      { lanes: [{ lane: 'nope', weight: 1, minUnits: 0 }] },
      { lanes: [{ lane: 'pl', weight: 11, minUnits: 0 }] },
      { lanes: [{ lane: 'pl', weight: 1, minUnits: -1 }] },
      { lanes: [{ lane: 'pl', weight: 1, minUnits: 0 }, { lane: 'pl', weight: 2, minUnits: 0 }] },
      { powerOrder: ['nope'] },
      { powerOrder: ['mine_t', 'mine_t'] },
      { backup: { enabled: true, minBatteryPct: 101 } },
      { routing: 'fastest' },
      { avoid: ['nope'] },
      { avoid: ['bridge_tiny', 'bridge_tiny'] },
      { lanes: [{ lane: 'pl', weight: 5, minUnits: 2 }, { lane: 'pl2', weight: 5, minUnits: 1 }] },
    ];
    for (const result of invalid) {
      const state = createWorld(twoLaneScenario, 9);
      stepController(twoLaneScenario, state, () => result);
      expect(state.controllerFaults).toBe(1);
      expect(state.settings).toEqual(defaultSettings(twoLaneScenario));
    }
  });

  it('a fault after a good result keeps the last good settings in force', () => {
    const state = createWorld(tinyScenario, 9);
    let throwNow = false;
    const decide = (obs: Obs): unknown => {
      if (throwNow) throw new Error('boom');
      if (obs.tick === 0) return { routing: 'least_congested' };
      return {};
    };

    stepController(tinyScenario, state, decide);
    expect(state.settings.routing).toBe('least_congested');

    state.tick = 10;
    throwNow = true;
    stepController(tinyScenario, state, decide);
    expect(state.controllerFaults).toBe(1);
    expect(state.settings.routing).toBe('least_congested');
  });

  it('stores a copy of the result, not the controller’s object', () => {
    const state = createWorld(tinyScenario, 9);
    const shared: Settings = { ...defaultSettings(tinyScenario), routing: 'least_congested' };
    stepController(tinyScenario, state, () => shared);
    shared.routing = 'shortest';
    expect(state.settings.routing).toBe('least_congested');
  });

  it('passes a frozen obs built from the current state to decide', () => {
    const state = createWorld(tinyScenario, 9);
    let captured: Obs | null = null;
    tick(tinyScenario, state, physics, (obs) => {
      captured = obs;
      return {};
    });
    expect(captured).not.toBeNull();
    expect(Object.isFrozen(captured)).toBe(true);
    expect(captured).toEqual(observe(tinyScenario, createWorld(tinyScenario, 9)));
  });
});

describe('policyController', () => {
  it('returns the base settings when no rule fires', () => {
    const base: Settings = {
      ...defaultSettings(tinyScenario),
      routing: 'least_congested',
      lanes: [{ lane: 'pl', weight: 9, minUnits: 1 }],
    };
    const policy: Policy = {
      v: 1,
      name: 'base-only',
      base,
      rules: [
        { note: 'never fires', when: [{ sensor: 'battery_pct', op: '>', value: 100 }], set: { routing: 'shortest' } },
      ],
    };
    expect(policyController(policy)(obsFixture())).toEqual(base);
  });

  it('applies rules whose conditions all hold, in order, later rules overriding', () => {
    const base: Settings = {
      ...defaultSettings(tinyScenario),
      lanes: [{ lane: 'pl', weight: 9, minUnits: 1 }],
    };
    const policy: Policy = {
      v: 1,
      name: 'rules',
      base,
      rules: [
        {
          note: 'low battery: enable backup',
          when: [{ sensor: 'battery_pct', op: '<', value: 60 }],
          set: { backup: { enabled: true, minBatteryPct: 40 } },
        },
        {
          note: 'day: calm routing',
          when: [{ sensor: 'is_day', op: '==', value: 1 }],
          set: {
            routing: 'least_congested',
            lanes: [{ lane: 'pl', weight: 3, minUnits: 0 }],
          },
        },
        {
          note: 'night rule that must not fire',
          when: [{ sensor: 'is_day', op: '==', value: 0 }],
          set: { routing: 'shortest' },
        },
      ],
    };

    const result = policyController(policy)(obsFixture()) as Settings;
    expect(result.backup).toEqual({ enabled: true, minBatteryPct: 40 });
    expect(result.routing).toBe('least_congested');
    expect(result.lanes).toEqual([{ lane: 'pl', weight: 3, minUnits: 0 }]);
  });

  it('skips a rule when one condition is false, and treats unknown sensors as false', () => {
    const policy: Policy = {
      v: 1,
      name: 'gated',
      base: defaultSettings(tinyScenario),
      rules: [
        {
          note: 'both must hold',
          when: [
            { sensor: 'battery_pct', op: '<', value: 60 },
            { sensor: 'is_day', op: '==', value: 0 },
          ],
          set: { routing: 'least_congested' },
        },
        {
          note: 'unknown sensor',
          when: [{ sensor: 'queue.nope', op: '>', value: 0 }],
          set: { routing: 'least_congested' },
        },
      ],
    };
    const result = policyController(policy)(obsFixture()) as Settings;
    expect(result.routing).toBe('shortest');
  });

  it('reads every sensor kind with all operators', () => {
    const obs = obsFixture({
      crossings: { bridge_tiny: { open: false, queue: 3, reopensIn: 12 } },
    });
    const truthy: Cond[] = [
      { sensor: 'battery_pct', op: '<', value: 51 },
      { sensor: 'battery_pct', op: '<=', value: 50 },
      { sensor: 'battery_pct', op: '==', value: 50 },
      { sensor: 'battery_pct', op: '>=', value: 50 },
      { sensor: 'battery_pct', op: '>', value: 49 },
      { sensor: 'is_day', op: '==', value: 1 },
      { sensor: 'idle_units', op: '==', value: 1 },
      { sensor: 'open.bridge_tiny', op: '==', value: 0 },
      { sensor: 'queue.bridge_tiny', op: '==', value: 3 },
      { sensor: 'in.smelter_t.iron_ore', op: '==', value: 2 },
      { sensor: 'out.mine_t.iron_ore', op: '==', value: 4 },
      { sensor: 'in.dock_t.plate', op: '==', value: 0 },
    ];
    for (const cond of truthy) {
      const policy: Policy = {
        v: 1,
        name: 's',
        base: defaultSettings(tinyScenario),
        rules: [{ note: 'one cond', when: [cond], set: { routing: 'least_congested' } }],
      };
      const result = policyController(policy)(obs) as Settings;
      expect(result.routing, JSON.stringify(cond)).toBe('least_congested');
    }
  });

  it('an invalid policy base faults through the same path and keeps the old settings', () => {
    const state = createWorld(tinyScenario, 9);
    const policy: Policy = {
      v: 1,
      name: 'bad-lane',
      base: { ...defaultSettings(tinyScenario), lanes: [{ lane: 'nope', weight: 1, minUnits: 0 }] },
      rules: [],
    };
    stepController(tinyScenario, state, policyController(policy));
    expect(state.controllerFaults).toBe(1);
    expect(state.settings).toEqual(defaultSettings(tinyScenario));
  });
});

describe('acceptance: same policy as object and through policyController give the same hashes', () => {
  const policyBase: Settings = {
    lanes: [{ lane: 'pl', weight: 8, minUnits: 1 }],
    powerOrder: ['smelter_t', 'mine_t', 'dock_t'],
    backup: { enabled: false, minBatteryPct: 0 },
    routing: 'least_congested',
    avoid: [],
  };
  const dormantPolicy: Policy = {
    v: 1,
    name: 'dormant',
    base: policyBase,
    rules: [{ note: 'never', when: [{ sensor: 'battery_pct', op: '>', value: 100 }], set: { routing: 'shortest' } }],
  };
  const firingPolicy: Policy = {
    v: 1,
    name: 'firing',
    base: policyBase,
    rules: [
      {
        note: 'day calm, night short',
        when: [{ sensor: 'is_day', op: '==', value: 1 }],
        set: { lanes: [{ lane: 'pl', weight: 2, minUnits: 0 }] },
      },
    ],
  };

  it('a policy returned as an object matches policyController at every checkpoint', () => {
    const asObject = checkpointHashes(() => dormantPolicy.base, 350);
    const throughPolicyController = checkpointHashes(policyController(dormantPolicy), 350);
    expect(asObject).toEqual(throughPolicyController);
  });

  it('neither run records a fault', () => {
    const objectState = createWorld(tinyScenario, 3);
    const policyState = createWorld(tinyScenario, 3);
    for (let t = 0; t < 120; t++) {
      tick(tinyScenario, objectState, physics, () => dormantPolicy.base);
      tick(tinyScenario, policyState, physics, policyController(dormantPolicy));
    }
    expect(objectState.controllerFaults).toBe(0);
    expect(policyState.controllerFaults).toBe(0);
    expect(objectState.settings).toEqual(policyState.settings);
  });

  it('a rule-firing policy is deterministic and differs from its dormant base', () => {
    const first = checkpointHashes(policyController(firingPolicy), 350);
    const second = checkpointHashes(policyController(firingPolicy), 350);
    expect(first).toEqual(second);
    expect(first).not.toEqual(checkpointHashes(policyController(dormantPolicy), 350));
  });
});

describe('tick wiring (step 2 before step 3)', () => {
  it('a controller zeroing the lane weight stops all hauling', () => {
    const state = createWorld(tinyScenario, 5);
    for (let t = 0; t < 200; t++) {
      tick(tinyScenario, state, physics, () => ({ lanes: [{ lane: 'pl', weight: 0, minUnits: 0 }] }));
    }
    expect(state.exports).toBe(0);
    expect(state.units.every((u) => u.job === null)).toBe(true);
    expect(state.controllerFaults).toBe(0);
    expect(state.settings.lanes[0]!.weight).toBe(0);
  });

  it('a decide returning the empty object keeps the defaults and lets the factory export', () => {
    const state = createWorld(tinyScenario, 5);
    for (let t = 0; t < 200; t++) tick(tinyScenario, state, physics, () => ({}));
    expect(state.exports).toBeGreaterThan(0);
    expect(state.controllerFaults).toBe(0);
    expect(state.settings).toEqual(defaultSettings(tinyScenario));
  });

  it('a throwing decide accumulates faults without changing settings', () => {
    const state = createWorld(tinyScenario, 5);
    const decide = (): unknown => {
      throw new Error('nope');
    };
    for (let t = 0; t < 25; t++) tick(tinyScenario, state, physics, decide);
    expect(state.controllerFaults).toBe(3);
    expect(state.settings).toEqual(defaultSettings(tinyScenario));
  });
});
