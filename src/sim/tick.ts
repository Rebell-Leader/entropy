import type {
  Decide,
  Effect,
  MachineDef,
  MachineState,
  PendingCommand,
  Physics,
  Scenario,
  WorldState,
} from '../contracts';

/**
 * Tick steps 1, 3, 4 and 5 of docs/04 §4 (WP1 step 4). One exported function
 * per tick step. Step 2 (controller) and steps 6–9 arrive in later WP1 steps.
 */
export function tick(
  scenario: Scenario,
  state: WorldState,
  _physics: Physics,
  _decide: Decide,
): void {
  stepCommands(scenario, state);
  const powered = stepPower(scenario, state);
  stepMachines(scenario, state, powered);
  stepBelts(scenario, state);
  state.tick += 1;
}

/** Tick step 1: apply due pending commands, expire effects, recompute crossings. */
export function stepCommands(scenario: Scenario, state: WorldState): void {
  const remaining: PendingCommand[] = [];
  for (let i = 0; i < state.pending.length; i++) {
    const entry = state.pending[i]!;
    if (entry.effectiveTick <= state.tick) {
      applyPending(scenario, state, entry);
    } else {
      remaining.push(entry);
    }
  }
  state.pending = remaining;

  const active: Effect[] = [];
  for (let i = 0; i < state.effects.length; i++) {
    const effect = state.effects[i]!;
    if (effect.untilTick > state.tick) active.push(effect);
  }
  state.effects = active;

  const crossingOpen: boolean[] = [];
  for (let c = 0; c < scenario.crossings.length; c++) {
    const crossing = scenario.crossings[c]!;
    let closed = false;
    for (let i = 0; i < state.effects.length; i++) {
      const effect = state.effects[i]!;
      if (effect.kind === 'close_crossing' && effect.target === crossing.id) {
        closed = true;
        break;
      }
    }
    crossingOpen.push(!closed);
  }
  state.crossingOpen = crossingOpen;
}

function applyPending(scenario: Scenario, state: WorldState, entry: PendingCommand): void {
  const cmd = entry.envelope.cmd;
  const id = entry.envelope.id;
  if (cmd.kind === 'set_controller') {
    state.controllerId = cmd.controllerId;
    state.controllerFaults = 0;
    return;
  }
  if (cmd.kind === 'add_units') {
    let nextId = 1;
    for (let i = 0; i < state.units.length; i++) {
      const unitId = state.units[i]!.id;
      if (unitId >= nextId) nextId = unitId + 1;
    }
    for (let k = 0; k < cmd.count; k++) {
      state.units.push({
        id: nextId + k,
        at: { kind: 'node', node: scenario.fleet.startNode },
        cargo: null,
        job: null,
        wait: 0,
      });
    }
    return;
  }

  const untilTick = state.tick + cmd.durationTicks;
  if (cmd.kind === 'close_crossing') {
    state.effects.push({
      id,
      kind: 'close_crossing',
      target: cmd.target,
      value: 1,
      untilTick,
    });
  } else if (cmd.kind === 'cut_power') {
    state.effects.push({
      id,
      kind: 'cut_power',
      target: cmd.source,
      value: cmd.pct,
      untilTick,
    });
  } else if (cmd.kind === 'slow_machine') {
    state.effects.push({
      id,
      kind: 'slow_machine',
      target: cmd.target,
      value: cmd.factor,
      untilTick,
    });
  } else if (cmd.kind === 'slow_loaded_units') {
    state.effects.push({
      id,
      kind: 'slow_loaded_units',
      target: null,
      value: cmd.factor,
      untilTick,
    });
  }
}

/** Tick step 3: allocate supply then battery in effective powerOrder. */
export function stepPower(scenario: Scenario, state: WorldState): boolean[] {
  const powered: boolean[] = [];
  for (let i = 0; i < scenario.machines.length; i++) powered.push(false);

  let supply = powerSupply(scenario, state);
  const order = effectivePowerOrder(scenario, state);

  for (let k = 0; k < order.length; k++) {
    const index = order[k]!;
    const def = scenario.machines[index]!;
    const machine = state.machines[index]!;
    if (!machine.enabled) continue;
    if (!(machine.cycle >= 0 || canStart(def, machine))) continue;

    const cost = def.draw;
    if (supply + state.battery < cost) {
      machine.status = 'unpowered';
      continue;
    }
    const fromSupply = Math.min(supply, cost);
    supply -= fromSupply;
    const fromBattery = cost - fromSupply;
    state.battery -= fromBattery;
    powered[index] = true;
  }

  if (supply > 0) {
    state.battery = Math.min(scenario.power.batteryCap, state.battery + supply);
  }
  return powered;
}

function powerSupply(scenario: Scenario, state: WorldState): number {
  const firmCut = cutPercent(state, 'firm');
  const solarCut = cutPercent(state, 'solar');
  const firm = scaleSupply(scenario.power.firm, firmCut);
  const solar = isDaylight(scenario, state.tick)
    ? scaleSupply(scenario.power.solar, solarCut)
    : 0;
  return firm + solar;
}

function isDaylight(scenario: Scenario, tick: number): boolean {
  const length = scenario.day.lengthTicks;
  if (length <= 0) return true;
  return tick % length < scenario.day.lightTicks;
}

function cutPercent(state: WorldState, source: 'firm' | 'solar'): number {
  let pct = 0;
  for (let i = 0; i < state.effects.length; i++) {
    const effect = state.effects[i]!;
    if (
      effect.kind === 'cut_power' &&
      effect.target === source &&
      effect.untilTick > state.tick
    ) {
      pct += effect.value;
    }
  }
  if (pct < 0) return 0;
  return pct > 100 ? 100 : pct;
}

function scaleSupply(base: number, cutPct: number): number {
  return Math.floor((base * (100 - cutPct)) / 100);
}

function effectivePowerOrder(scenario: Scenario, state: WorldState): number[] {
  const order: number[] = [];
  const seen: boolean[] = [];
  for (let i = 0; i < scenario.machines.length; i++) seen.push(false);

  for (let k = 0; k < state.settings.powerOrder.length; k++) {
    const index = findMachineIndex(scenario, state.settings.powerOrder[k]!);
    if (index >= 0 && !seen[index]) {
      seen[index] = true;
      order.push(index);
    }
  }
  for (let i = 0; i < scenario.machines.length; i++) {
    if (!seen[i]) order.push(i);
  }
  return order;
}

/** Tick step 4: run machines, start cycles, handle dock exports and backup mine. */
export function stepMachines(scenario: Scenario, state: WorldState, powered: boolean[]): void {
  const backupOn =
    state.settings.backup.enabled &&
    batteryPercent(scenario, state) >= state.settings.backup.minBatteryPct;

  for (let i = 0; i < scenario.machines.length; i++) {
    const def = scenario.machines[i]!;
    const machine = state.machines[i]!;

    if (def.startsEnabled) {
      machine.enabled = true;
    } else {
      machine.enabled = backupOn;
    }
    if (!machine.enabled) {
      machine.status = 'disabled';
      continue;
    }

    if (def.kind === 'dock') {
      if (!powered[i]) {
        machine.status = canStart(def, machine) ? 'unpowered' : idleStatus(def, machine);
        continue;
      }
      let exported = 0;
      for (let b = 0; b < machine.in.length; b++) {
        const buffer = machine.in[b]!;
        if (buffer.stock > 0) {
          exported += buffer.stock;
          state.exports += buffer.stock;
          buffer.stock = 0;
        }
      }
      machine.status = exported > 0 ? 'running' : 'starved';
      continue;
    }

    if (!powered[i]) {
      if (machine.cycle >= 0 || canStart(def, machine)) {
        machine.status = 'unpowered';
      } else {
        machine.status = idleStatus(def, machine);
      }
      continue;
    }

    if (machine.cycle >= 0) {
      const factor = slowMachineFactor(state, def.id);
      const advance = factor <= 0 || state.tick % factor === 0;
      if (advance) {
        machine.cycle += 1;
        if (machine.cycle >= def.cycleTicks) {
          addOutputs(def, machine);
          machine.cycle = -1;
        }
      }
      if (machine.cycle >= 0) {
        machine.status = 'running';
        continue;
      }
    }

    if (canStart(def, machine)) {
      consumeInputs(def, machine);
      machine.cycle = 0;
      machine.status = 'running';
    } else {
      machine.status = idleStatus(def, machine);
    }
  }
}

function batteryPercent(scenario: Scenario, state: WorldState): number {
  const cap = scenario.power.batteryCap;
  if (cap <= 0) return 0;
  return Math.floor((state.battery * 100) / cap);
}

function slowMachineFactor(state: WorldState, machineId: string): number {
  let factor = 0;
  for (let i = 0; i < state.effects.length; i++) {
    const effect = state.effects[i]!;
    if (
      effect.kind === 'slow_machine' &&
      effect.target === machineId &&
      effect.untilTick > state.tick &&
      effect.value > factor
    ) {
      factor = effect.value;
    }
  }
  return factor;
}

function canStart(def: MachineDef, machine: MachineState): boolean {
  for (let i = 0; i < def.inputs.length; i++) {
    if (machine.in[i]!.stock < def.inputs[i]!.qty) return false;
  }
  for (let i = 0; i < def.outputs.length; i++) {
    if (machine.out[i]!.stock + def.outputs[i]!.qty > def.bufferCap) return false;
  }
  return true;
}

function idleStatus(def: MachineDef, machine: MachineState): 'starved' | 'blocked' {
  for (let i = 0; i < def.inputs.length; i++) {
    if (machine.in[i]!.stock < def.inputs[i]!.qty) return 'starved';
  }
  return 'blocked';
}

function consumeInputs(def: MachineDef, machine: MachineState): void {
  for (let i = 0; i < def.inputs.length; i++) {
    machine.in[i]!.stock -= def.inputs[i]!.qty;
  }
}

function addOutputs(def: MachineDef, machine: MachineState): void {
  for (let i = 0; i < def.outputs.length; i++) {
    machine.out[i]!.stock += def.outputs[i]!.qty;
  }
}

/** Tick step 5: move one item per belt on each interval tick. */
export function stepBelts(scenario: Scenario, state: WorldState): void {
  for (let b = 0; b < scenario.belts.length; b++) {
    const belt = scenario.belts[b]!;
    if (belt.intervalTicks <= 0 || state.tick % belt.intervalTicks !== 0) continue;

    const fromIndex = findMachineIndex(scenario, belt.from);
    const toIndex = findMachineIndex(scenario, belt.to);
    if (fromIndex < 0 || toIndex < 0) continue;

    const fromDef = scenario.machines[fromIndex]!;
    const toDef = scenario.machines[toIndex]!;
    const outIndex = findBufferIndex(fromDef.outputs, belt.item);
    const inIndex = findBufferIndex(toDef.inputs, belt.item);
    if (outIndex < 0 || inIndex < 0) continue;

    const outBuffer = state.machines[fromIndex]!.out[outIndex]!;
    const inBuffer = state.machines[toIndex]!.in[inIndex]!;
    if (outBuffer.stock - outBuffer.reserved < 1) continue;
    if (inBuffer.stock + inBuffer.reserved + 1 > toDef.bufferCap) continue;

    outBuffer.stock -= 1;
    inBuffer.stock += 1;
  }
}

function findMachineIndex(scenario: Scenario, id: string): number {
  for (let i = 0; i < scenario.machines.length; i++) {
    if (scenario.machines[i]!.id === id) return i;
  }
  return -1;
}

function findBufferIndex(buffers: { item: string }[], item: string): number {
  for (let i = 0; i < buffers.length; i++) {
    if (buffers[i]!.item === item) return i;
  }
  return -1;
}
