import { describe, expect, it } from 'vitest';
import type {
  MachineDef,
  PendingCommand,
  PlayerCommand,
  Scenario,
  SystemCommand,
  WorldState,
} from '../src/contracts';
import { createWorld, stepBelts, stepCommands, stepMachines, stepPower, tick } from '../src/sim';
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };
const noopDecide = () => null;

function pending(
  id: string,
  effectiveTick: number,
  cmd: PlayerCommand | SystemCommand,
): PendingCommand {
  return { envelope: { id, expectedRevision: null, cmd }, effectiveTick };
}

/** Makes every tiny-scenario machine unable/unwilling to start, so only supply matters. */
function blockAllMachines(state: WorldState): void {
  state.machines[0]!.out[0]!.stock = 12; // mine output full -> blocked
  state.machines[1]!.in[0]!.stock = 0; // smelter starved
  state.machines[2]!.in[0]!.stock = 0; // dock starved
}

const backupDef: MachineDef = {
  id: 'backup_t',
  kind: 'mine',
  node: 'n_mine',
  inputs: [],
  outputs: [{ item: 'copper_ore', qty: 2 }],
  cycleTicks: 80,
  draw: 5,
  bufferCap: 12,
  serviceTicks: 2,
  startsEnabled: false,
};

const backupScenario: Scenario = {
  ...tinyScenario,
  id: 'tiny_backup',
  machines: [...tinyScenario.machines, backupDef],
};

function checkI1I3(scenario: Scenario, state: WorldState): string[] {
  const errors: string[] = [];
  if (state.battery < 0) errors.push(`battery ${state.battery} < 0`);
  if (state.battery > scenario.power.batteryCap) {
    errors.push(`battery ${state.battery} > cap ${scenario.power.batteryCap}`);
  }
  for (let i = 0; i < scenario.edges.length; i++) {
    const load = state.edgeLoad[i]!;
    const cap = scenario.edges[i]!.capacity;
    if (load < 0) errors.push(`edgeLoad[${i}] ${load} < 0`);
    if (load > cap) errors.push(`edgeLoad[${i}] ${load} > cap ${cap}`);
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

describe('stepCommands (tick step 1)', () => {
  it('applies due pending commands and keeps future ones', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 5;
    state.pending = [
      pending('c2', 5, { kind: 'add_units', count: 1 }),
      pending('c1', 5, { kind: 'add_units', count: 2 }),
      pending('c3', 6, { kind: 'add_units', count: 1 }),
    ];
    stepCommands(tinyScenario, state);
    expect(state.units.map((u) => u.id)).toEqual([1, 2, 3, 4, 5]);
    expect(state.pending.map((p) => p.envelope.id)).toEqual(['c3']);
    for (const unit of state.units.slice(2)) {
      expect(unit.at).toEqual({ kind: 'node', node: tinyScenario.fleet.startNode });
      expect(unit.cargo).toBeNull();
      expect(unit.job).toBeNull();
      expect(unit.wait).toBe(0);
    }
  });

  it('closes a crossing with an effect and reopens it when the effect expires', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 1;
    state.pending = [
      pending('close1', 1, {
        kind: 'close_crossing',
        target: 'bridge_tiny',
        durationTicks: 100,
      }),
    ];
    stepCommands(tinyScenario, state);
    expect(state.effects).toEqual([
      { id: 'close1', kind: 'close_crossing', target: 'bridge_tiny', value: 1, untilTick: 101 },
    ]);
    expect(state.crossingOpen).toEqual([false]);

    state.tick = 100;
    stepCommands(tinyScenario, state);
    expect(state.effects).toHaveLength(1);
    expect(state.crossingOpen).toEqual([false]);

    state.tick = 101;
    stepCommands(tinyScenario, state);
    expect(state.effects).toEqual([]);
    expect(state.crossingOpen).toEqual([true]);
  });

  it('applies cut_power, slow_machine and slow_loaded_units as effects in acceptance order', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 10;
    state.pending = [
      pending('e1', 10, { kind: 'cut_power', source: 'solar', pct: 50, durationTicks: 30 }),
      pending('e2', 10, { kind: 'slow_machine', target: 'mine_t', factor: 3, durationTicks: 20 }),
      pending('e3', 10, { kind: 'slow_loaded_units', factor: 2, durationTicks: 40 }),
    ];
    stepCommands(tinyScenario, state);
    expect(state.effects).toEqual([
      { id: 'e1', kind: 'cut_power', target: 'solar', value: 50, untilTick: 40 },
      { id: 'e2', kind: 'slow_machine', target: 'mine_t', value: 3, untilTick: 30 },
      { id: 'e3', kind: 'slow_loaded_units', target: null, value: 2, untilTick: 50 },
    ]);
    expect(state.pending).toEqual([]);
  });

  it('applies set_controller by switching controllerId and resetting faults without touching revision', () => {
    const state = createWorld(tinyScenario, 1);
    state.revision = 4;
    state.controllerFaults = 3;
    state.tick = 2;
    state.pending = [
      {
        envelope: {
          id: 'sc1',
          expectedRevision: 4,
          cmd: { kind: 'set_controller', controllerId: 'ctrl_a', candidateId: 'cand_1' },
        },
        effectiveTick: 2,
      },
    ];
    stepCommands(tinyScenario, state);
    expect(state.controllerId).toBe('ctrl_a');
    expect(state.controllerFaults).toBe(0);
    expect(state.revision).toBe(4);
    expect(state.pending).toEqual([]);
  });

  it('expires only effects with untilTick <= tick and stays closed while any closure remains', () => {
    const state = createWorld(tinyScenario, 1);
    state.effects = [
      { id: 'a', kind: 'close_crossing', target: 'bridge_tiny', value: 1, untilTick: 5 },
      { id: 'b', kind: 'close_crossing', target: 'bridge_tiny', value: 1, untilTick: 8 },
      { id: 'c', kind: 'cut_power', target: 'firm', value: 20, untilTick: 6 },
    ];
    state.tick = 5;
    stepCommands(tinyScenario, state);
    expect(state.effects.map((e) => e.id)).toEqual(['b', 'c']);
    expect(state.crossingOpen).toEqual([false]);

    state.tick = 8;
    stepCommands(tinyScenario, state);
    expect(state.effects).toEqual([]);
    expect(state.crossingOpen).toEqual([true]);
  });
});

describe('stepPower (tick step 3)', () => {
  it('uses firm plus solar in daylight and firm only at night, charging leftover supply', () => {
    const day = createWorld(tinyScenario, 1);
    day.battery = 0;
    blockAllMachines(day);
    const dayPowered = stepPower(tinyScenario, day);
    expect(dayPowered).toEqual([false, false, false]);
    expect(day.battery).toBe(10); // firm 6 + solar 4

    const night = createWorld(tinyScenario, 1);
    night.tick = 150; // day length 200, light 120
    night.battery = 0;
    blockAllMachines(night);
    stepPower(tinyScenario, night);
    expect(night.battery).toBe(6); // firm only
  });

  it('scales each supply source by active cut_power effects and ignores expired ones', () => {
    const state = createWorld(tinyScenario, 1);
    state.battery = 0;
    blockAllMachines(state);
    state.effects = [
      { id: 'cut_s', kind: 'cut_power', target: 'solar', value: 50, untilTick: 1 },
      { id: 'cut_f', kind: 'cut_power', target: 'firm', value: 50, untilTick: 1 },
      { id: 'expired', kind: 'cut_power', target: 'firm', value: 100, untilTick: 0 },
    ];
    stepPower(tinyScenario, state);
    // firm 6 * 50% = 3, solar 4 * 50% = 2 => 5; expired effect ignored
    expect(state.battery).toBe(5);
  });

  it('charges the battery only up to its capacity', () => {
    const state = createWorld(tinyScenario, 1);
    state.battery = 598;
    blockAllMachines(state);
    stepPower(tinyScenario, state);
    expect(state.battery).toBe(600);
  });

  it('grants from supply first then battery, in effective powerOrder', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 150; // night: firm 6, solar 0
    state.battery = 10;
    state.effects = [{ id: 'cut', kind: 'cut_power', target: 'firm', value: 50, untilTick: 200 }];
    state.machines[1]!.in[0]!.stock = 2; // smelter can start
    const powered = stepPower(tinyScenario, state);
    // firm scaled to 3; mine draws 2, smelter draws 3 (1 supply + 2 battery)
    expect(powered).toEqual([true, true, false]);
    expect(state.battery).toBe(8);
  });

  it('marks a machine unpowered and spends nothing when supply and battery cannot cover its draw', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 150;
    state.battery = 1;
    state.effects = [{ id: 'cut', kind: 'cut_power', target: 'firm', value: 100, untilTick: 200 }];
    state.machines[1]!.in[0]!.stock = 2;
    state.machines[1]!.cycle = 5;
    const powered = stepPower(tinyScenario, state);
    expect(powered).toEqual([false, false, false]);
    expect(state.battery).toBe(1);
    expect(state.machines[0]!.status).toBe('unpowered');
    expect(state.machines[1]!.status).toBe('unpowered');
    expect(state.machines[1]!.in[0]!.stock).toBe(2);
    expect(state.machines[1]!.cycle).toBe(5);
  });

  it('honours settings.powerOrder and appends machines missing from it in scenario order', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 150;
    state.battery = 3;
    state.effects = [{ id: 'cut', kind: 'cut_power', target: 'firm', value: 100, untilTick: 200 }];
    state.machines[1]!.in[0]!.stock = 2; // smelter can start
    state.settings.powerOrder = ['smelter_t'];
    const powered = stepPower(tinyScenario, state);
    expect(powered).toEqual([false, true, false]); // smelter first, mine appended
    expect(state.battery).toBe(0);
    expect(state.machines[0]!.status).toBe('unpowered');
  });

  it('does not grant power to disabled machines', () => {
    const state = createWorld(tinyScenario, 1);
    state.battery = 0;
    state.machines[0]!.enabled = false;
    const powered = stepPower(tinyScenario, state);
    expect(powered).toEqual([false, false, false]);
    expect(state.battery).toBe(10); // leftover supply charges the battery
  });

  it('treats a mid-cycle machine as wanting power even when its output buffer is full', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 150;
    state.battery = 0;
    state.machines[0]!.cycle = 10;
    state.machines[0]!.out[0]!.stock = 12;
    state.effects = [{ id: 'cut', kind: 'cut_power', target: 'firm', value: 100, untilTick: 200 }];
    const powered = stepPower(tinyScenario, state);
    expect(powered[0]).toBe(false);
    expect(state.machines[0]!.status).toBe('unpowered');
  });
});

describe('stepMachines (tick step 4)', () => {
  it('starts an idle powered machine, consuming inputs at start, and reports starved otherwise', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[1]!.in[0]!.stock = 2;
    stepMachines(tinyScenario, state, [true, true, false]);
    expect(state.machines[0]!.cycle).toBe(0);
    expect(state.machines[0]!.status).toBe('running');
    expect(state.machines[1]!.cycle).toBe(0);
    expect(state.machines[1]!.status).toBe('running');
    expect(state.machines[1]!.in[0]!.stock).toBe(0);
    expect(state.machines[1]!.out[0]!.stock).toBe(0);
    expect(state.machines[2]!.status).toBe('starved');
  });

  it('reports blocked when inputs are present but output space is insufficient', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[1]!.in[0]!.stock = 2;
    state.machines[1]!.out[0]!.stock = 11; // cap 12, +2 > 12
    stepMachines(tinyScenario, state, [false, true, false]);
    expect(state.machines[1]!.status).toBe('blocked');
    expect(state.machines[1]!.cycle).toBe(-1);
    expect(state.machines[1]!.in[0]!.stock).toBe(2);
  });

  it('prefers starved when both an input is missing and the output is full', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[1]!.in[0]!.stock = 1;
    state.machines[1]!.out[0]!.stock = 11;
    stepMachines(tinyScenario, state, [false, true, false]);
    expect(state.machines[1]!.status).toBe('starved');
  });

  it('advances a powered mid-cycle machine and completes at cycleTicks', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 5;
    state.machines[1]!.cycle = 39;
    state.machines[1]!.in[0]!.stock = 2;
    state.machines[1]!.out[0]!.stock = 10;
    stepMachines(tinyScenario, state, [false, true, false]);
    expect(state.machines[1]!.out[0]!.stock).toBe(12);
    expect(state.machines[1]!.cycle).toBe(-1);
    expect(state.machines[1]!.status).toBe('blocked');
    expect(state.machines[1]!.in[0]!.stock).toBe(2);
  });

  it('restarts immediately after completing when inputs and output space allow', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[0]!.cycle = 39;
    stepMachines(tinyScenario, state, [true, false, false]);
    expect(state.machines[0]!.out[0]!.stock).toBe(2);
    expect(state.machines[0]!.cycle).toBe(0);
    expect(state.machines[0]!.status).toBe('running');
  });

  it('advances under a slow_machine effect only when tick % factor == 0', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[0]!.cycle = 0;
    state.effects = [{ id: 's', kind: 'slow_machine', target: 'mine_t', value: 3, untilTick: 100 }];
    state.tick = 4;
    stepMachines(tinyScenario, state, [true, false, false]);
    expect(state.machines[0]!.cycle).toBe(0);
    expect(state.machines[0]!.status).toBe('running');
    state.tick = 6;
    stepMachines(tinyScenario, state, [true, false, false]);
    expect(state.machines[0]!.cycle).toBe(1);
  });

  it('does not progress or consume inputs when unpowered', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[1]!.cycle = 7;
    state.machines[1]!.in[0]!.stock = 2;
    stepMachines(tinyScenario, state, [false, false, false]);
    expect(state.machines[1]!.cycle).toBe(7);
    expect(state.machines[1]!.status).toBe('unpowered');
    expect(state.machines[1]!.in[0]!.stock).toBe(2);

    const idle = createWorld(tinyScenario, 1);
    stepMachines(tinyScenario, idle, [false, false, false]);
    expect(idle.machines[0]!.status).toBe('unpowered');
    expect(idle.machines[0]!.cycle).toBe(-1);
  });

  it('turns each item in the dock input into one export immediately', () => {
    const state = createWorld(tinyScenario, 1);
    state.machines[2]!.in[0]!.stock = 3;
    stepMachines(tinyScenario, state, [false, false, true]);
    expect(state.exports).toBe(3);
    expect(state.machines[2]!.in[0]!.stock).toBe(0);
    expect(state.machines[2]!.status).toBe('running');

    const empty = createWorld(tinyScenario, 1);
    stepMachines(tinyScenario, empty, [false, false, true]);
    expect(empty.exports).toBe(0);
    expect(empty.machines[2]!.status).toBe('starved');
  });

  it('enables the backup mine only when backup is enabled and battery percent is at least minBatteryPct', () => {
    const state = createWorld(backupScenario, 1);
    state.settings.backup = { enabled: true, minBatteryPct: 50 };
    state.battery = 300; // 50%
    const powered = [false, false, false, true];
    stepMachines(backupScenario, state, powered);
    expect(state.machines[3]!.enabled).toBe(true);
    expect(state.machines[3]!.cycle).toBe(0);
    expect(state.machines[3]!.status).toBe('running');

    state.battery = 299; // 49%
    stepMachines(backupScenario, state, powered);
    expect(state.machines[3]!.enabled).toBe(false);
    expect(state.machines[3]!.status).toBe('disabled');

    state.battery = 600;
    state.settings.backup.enabled = false;
    stepMachines(backupScenario, state, powered);
    expect(state.machines[3]!.enabled).toBe(false);
    expect(state.machines[3]!.status).toBe('disabled');
  });

  it('marks a newly enabled backup mine unpowered when it was not granted power', () => {
    const state = createWorld(backupScenario, 1);
    state.settings.backup = { enabled: true, minBatteryPct: 50 };
    stepMachines(backupScenario, state, [false, false, false, false]);
    expect(state.machines[3]!.enabled).toBe(true);
    expect(state.machines[3]!.cycle).toBe(-1);
    expect(state.machines[3]!.status).toBe('unpowered');
  });
});

describe('stepBelts (tick step 5)', () => {
  it('moves one item every intervalTicks when source has unreserved stock and destination has space', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 20;
    state.machines[0]!.out[0]!.stock = 3;
    stepBelts(tinyScenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(2);
    expect(state.machines[1]!.in[0]!.stock).toBe(1);

    state.tick = 21;
    stepBelts(tinyScenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(2);
    expect(state.machines[1]!.in[0]!.stock).toBe(1);

    state.tick = 40;
    stepBelts(tinyScenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(1);
    expect(state.machines[1]!.in[0]!.stock).toBe(2);
  });

  it('does not move stock reserved for outgoing haulers', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 20;
    state.machines[0]!.out[0]!.stock = 2;
    state.machines[0]!.out[0]!.reserved = 2;
    stepBelts(tinyScenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(2);
    expect(state.machines[1]!.in[0]!.stock).toBe(0);

    state.machines[0]!.out[0]!.stock = 3;
    state.machines[0]!.out[0]!.reserved = 2;
    stepBelts(tinyScenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(2);
    expect(state.machines[1]!.in[0]!.stock).toBe(1);
  });

  it('does not move into reserved destination space and moves when one unreserved slot is free', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 20;
    state.machines[0]!.out[0]!.stock = 3;
    state.machines[1]!.in[0]!.stock = 10;
    state.machines[1]!.in[0]!.reserved = 2; // cap 12, full including reservations
    stepBelts(tinyScenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(3);
    expect(state.machines[1]!.in[0]!.stock).toBe(10);

    state.machines[1]!.in[0]!.stock = 11;
    state.machines[1]!.in[0]!.reserved = 0; // one free slot
    stepBelts(tinyScenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(2);
    expect(state.machines[1]!.in[0]!.stock).toBe(12);
  });

  it('processes belts in scenario order', () => {
    const scenario: Scenario = {
      ...tinyScenario,
      belts: [
        { from: 'mine_t', to: 'smelter_t', item: 'iron_ore', intervalTicks: 20 },
        { from: 'mine_t', to: 'smelter_t', item: 'iron_ore', intervalTicks: 20 },
      ],
    };
    const state = createWorld(scenario, 1);
    state.tick = 20;
    state.machines[0]!.out[0]!.stock = 1;
    stepBelts(scenario, state);
    expect(state.machines[0]!.out[0]!.stock).toBe(0);
    expect(state.machines[1]!.in[0]!.stock).toBe(1);
  });
});

describe('tick steps 1, 3, 4, 5 together', () => {
  it('runs commands, power, machines and belts in order and advances the clock', () => {
    const state = createWorld(tinyScenario, 1);
    state.pending = [
      pending('close', 0, { kind: 'close_crossing', target: 'bridge_tiny', durationTicks: 100 }),
    ];
    tick(tinyScenario, state, physics, noopDecide);
    expect(state.tick).toBe(1);
    expect(state.crossingOpen).toEqual([false]);
    expect(state.machines[0]!.cycle).toBe(0);
    expect(state.machines[0]!.status).toBe('running');
    expect(state.machines[1]!.status).toBe('starved');
  });
});

describe('I1 and I3 over 2,000 ticks', () => {
  it('hold on the tiny scenario for 2,000 ticks', () => {
    const state = createWorld(tinyScenario, 7);
    for (let t = 0; t < 2000; t++) {
      tick(tinyScenario, state, physics, noopDecide);
      const errors = checkI1I3(tinyScenario, state);
      if (errors.length > 0) expect(errors, `tick ${t}`).toEqual([]);
    }
    expect(state.tick).toBe(2000);
  });

  it('hold for 2,000 ticks with a draining battery', () => {
    const lowPower: Scenario = {
      ...tinyScenario,
      id: 'tiny_low_power',
      power: { firm: 2, solar: 0, batteryCap: 10 },
    };
    const state = createWorld(lowPower, 7);
    for (let t = 0; t < 2000; t++) {
      tick(lowPower, state, physics, noopDecide);
      const errors = checkI1I3(lowPower, state);
      if (errors.length > 0) expect(errors, `tick ${t}`).toEqual([]);
    }
    expect(state.battery).toBeGreaterThanOrEqual(0);
  });
});
