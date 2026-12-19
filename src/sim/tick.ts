import type {
  Assign,
  AssignOption,
  Decide,
  EdgeDef,
  Effect,
  Job,
  MachineDef,
  MachineState,
  Obs,
  PendingCommand,
  Physics,
  Scenario,
  UnitState,
  WorldState,
} from '../contracts';
import { findRoute, isEdgeOpen, type Route } from './router';
import { observe, stepController } from './controller';
import {
  batteryPercent,
  crossingQueue,
  findBufferIndex,
  findEdgeIndex,
  findLaneDef,
  findLaneIndex,
  findMachineIndex,
  isDaylight,
  unitsOnLane,
} from './lookup';

/**
 * Tick steps 1–9 of docs/04 §4 (WP1 steps 4–7). One exported function per
 * tick step.
 */
export function tick(
  scenario: Scenario,
  state: WorldState,
  _physics: Physics,
  decide: Decide,
  assign?: Assign,
): void {
  const crossingsBefore = state.crossingOpen.slice();
  stepCommands(scenario, state);
  const crossingChanged = crossingOpenChanged(crossingsBefore, state.crossingOpen);
  stepController(scenario, state, decide);
  const powered = stepPower(scenario, state);
  stepMachines(scenario, state, powered);
  stepBelts(scenario, state);
  stepDispatch(scenario, state, assign);
  stepMovement(scenario, state, crossingChanged);
  stepTransfers(scenario, state);
  stepStats(scenario, state);
  state.tick += 1;
}

function crossingOpenChanged(before: boolean[], after: boolean[]): boolean {
  if (before.length !== after.length) return true;
  for (let i = 0; i < before.length; i++) {
    if (before[i] !== after[i]) return true;
  }
  return false;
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
    state.stats.energyUsed += cost;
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

/** Tick step 6: assign idle units to eligible lanes and reserve their cargo. */
export interface DispatchOptionInternal {
  laneIndex: number;
  qty: number;
  route: Route;
  diff: number;
  score: number;
  option: AssignOption;
}

export function buildDispatchOptions(
  scenario: Scenario,
  state: WorldState,
  node: string,
  remaining: number,
): DispatchOptionInternal[] {
  const options: DispatchOptionInternal[] = [];
  const cargoCap = scenario.fleet.cargoCap;
  if (cargoCap <= 0) return options;
  for (let j = 0; j < scenario.lanes.length; j++) {
    const lane = scenario.lanes[j]!;
    const sourceIdx = findMachineIndex(scenario, lane.from);
    const destIdx = findMachineIndex(scenario, lane.to);
    if (sourceIdx < 0 || destIdx < 0) continue;
    const sourceDef = scenario.machines[sourceIdx]!;
    const destDef = scenario.machines[destIdx]!;
    const outIdx = findBufferIndex(sourceDef.outputs, lane.item);
    const inIdx = findBufferIndex(destDef.inputs, lane.item);
    if (outIdx < 0 || inIdx < 0) continue;

    const setting = laneSetting(state, lane.id);
    if (setting.weight <= 0) continue;

    const outBuffer = state.machines[sourceIdx]!.out[outIdx]!;
    const inBuffer = state.machines[destIdx]!.in[inIdx]!;
    const sourceStock = outBuffer.stock - outBuffer.reserved;
    const destFree = destDef.bufferCap - inBuffer.stock - inBuffer.reserved;
    const qty = Math.min(cargoCap, sourceStock, destFree);
    if (qty < 1) continue;

    const route = findRoute(scenario, state, node, sourceDef.node);
    if (route === null) continue;
    const travel = route.cost + remaining;
    const onLane = unitsOnLane(state, lane.id);
    const diff = setting.minUnits - onLane;
    const score = (setting.weight * 100 * qty) / cargoCap - travel;
    const trip = findRoute(scenario, state, sourceDef.node, destDef.node);
    options.push({
      laneIndex: j,
      qty,
      route,
      diff,
      score,
      option: {
        lane: lane.id,
        qty,
        toSourceTicks: travel,
        tripTicks: trip === null ? 0 : trip.cost,
        sourceStock,
        destFree,
        unitsOnLane: onLane,
      },
    });
  }
  return options;
}

export function buildDispatchOptionsForUnit(
  scenario: Scenario,
  state: WorldState,
  unit: UnitState,
): DispatchOptionInternal[] {
  const position = unitPosition(scenario, unit);
  if (position.node === '') return [];
  return buildDispatchOptions(scenario, state, position.node, position.remaining);
}

export function stepDispatch(
  scenario: Scenario,
  state: WorldState,
  assign?: Assign,
): void {
  const order = unitOrderById(state);
  let sharedObs: Obs | null = null;
  for (let k = 0; k < order.length; k++) {
    const unit = state.units[order[k]!]!;
    if (unit.job !== null) continue;
    if (unit.cargo !== null) continue;
    const position = unitPosition(scenario, unit);
    if (position.node === '') continue;

    const eligible = buildDispatchOptions(
      scenario,
      state,
      position.node,
      position.remaining,
    );
    let diffChoice: DispatchOptionInternal | null = null;
    let scoreChoice: DispatchOptionInternal | null = null;
    for (let j = 0; j < eligible.length; j++) {
      const entry = eligible[j]!;
      if (entry.diff > 0 && (diffChoice === null || entry.diff > diffChoice.diff)) {
        diffChoice = entry;
      }
      if (scoreChoice === null || entry.score > scoreChoice.score) {
        scoreChoice = entry;
      }
    }

    let chosen: DispatchOptionInternal | null = null;
    if (assign !== undefined) {
      if (sharedObs === null) sharedObs = observe(scenario, state);
      const unitArg = Object.freeze({ id: unit.id, node: position.node });
      const optionsArg = Object.freeze(
        eligible.map((entry) => Object.freeze({ ...entry.option })),
      );
      let returned: unknown;
      let threw = false;
      try {
        returned = assign(unitArg, optionsArg, sharedObs);
      } catch {
        threw = true;
      }
      if (threw) {
        state.controllerFaults += 1;
      } else if (returned === null) {
        // null falls back to the built-in rule below
      } else if (typeof returned === 'string') {
        const matched = eligible.find((entry) => entry.option.lane === returned);
        if (matched !== undefined) chosen = matched;
        else state.controllerFaults += 1;
      } else {
        state.controllerFaults += 1;
      }
    }
    if (chosen === null) chosen = diffChoice ?? scoreChoice;
    if (chosen === null) continue;

    const lane = scenario.lanes[chosen.laneIndex]!;
    const sourceIdx = findMachineIndex(scenario, lane.from)!;
    const destIdx = findMachineIndex(scenario, lane.to)!;
    const sourceDef = scenario.machines[sourceIdx]!;
    const destDef = scenario.machines[destIdx]!;
    const outIdx = findBufferIndex(sourceDef.outputs, lane.item)!;
    const inIdx = findBufferIndex(destDef.inputs, lane.item)!;
    state.machines[sourceIdx]!.out[outIdx]!.reserved += chosen.qty;
    state.machines[destIdx]!.in[inIdx]!.reserved += chosen.qty;
    unit.job = {
      lane: lane.id,
      qty: chosen.qty,
      phase: 'to_source',
      path: chosen.route.path,
      busyUntil: 0,
    };
    unit.wait = 0;
  }
}

/** Tick step 7: move units, honour edge capacity and crossings, replan and cancel. */
export function stepMovement(
  scenario: Scenario,
  state: WorldState,
  crossingChanged = false,
): void {
  const order = unitOrderByWait(state);
  for (let k = 0; k < order.length; k++) {
    const unit = state.units[order[k]!]!;

    if (unit.at.kind === 'edge') {
      const at = unit.at;
      const eIdx = findEdgeIndex(scenario, at.edge);
      at.t += 1;
      unit.wait = 0;
      if (at.t >= at.tEnd) {
        if (eIdx >= 0) {
          const edge = scenario.edges[eIdx]!;
          unit.at = { kind: 'node', node: edge.to };
          if (state.edgeLoad[eIdx]! > 0) state.edgeLoad[eIdx] = state.edgeLoad[eIdx]! - 1;
        }
      }
      continue;
    }

    if (unit.job === null) {
      unit.wait = 0;
      continue;
    }
    const job = unit.job;
    const movingPhase = job.phase === 'to_source' || job.phase === 'to_dest';
    const targetNode = movingPhase ? jobTargetNode(scenario, job) : null;
    if (!movingPhase || targetNode === null || unit.at.node === targetNode) {
      unit.wait = 0;
      continue;
    }

    if (crossingChanged) replanJobPath(scenario, state, unit);
    if (job.path.length > 0) {
      const nextEdgeId = job.path[0]!;
      const eIdx = findEdgeIndex(scenario, nextEdgeId);
      if (eIdx >= 0) {
        const edge = scenario.edges[eIdx]!;
        if (state.edgeLoad[eIdx]! < edge.capacity && isEdgeOpen(scenario, state, nextEdgeId)) {
          job.path = job.path.slice(1);
          unit.at = {
            kind: 'edge',
            edge: nextEdgeId,
            t: 0,
            tEnd: edgeDuration(state, edge, unit),
          };
          state.edgeLoad[eIdx] = state.edgeLoad[eIdx]! + 1;
          unit.wait = 0;
          continue;
        }
      }
    }

    // Blocked at a node away from the phase target: empty path, full edge or
    // closed crossing (docs/04 §4 step 7).
    unit.wait += 1;
    if (unit.wait % 20 === 0) replanJobPath(scenario, state, unit);
    if (unit.wait >= 100 && job.phase === 'to_source') cancelJob(scenario, state, unit);
  }
}

/** Tick step 8: load and unload units through machine ports. */
export function stepTransfers(scenario: Scenario, state: WorldState): void {
  const order = unitOrderById(state);

  // Finish services that are due before starting new ones on the same port.
  for (let k = 0; k < order.length; k++) {
    const unit = state.units[order[k]!]!;
    const job = unit.job;
    if (job === null) continue;
    if (job.phase !== 'loading' && job.phase !== 'unloading') continue;
    if (job.busyUntil > state.tick) continue;
    completeService(scenario, state, unit, job);
  }

  for (let k = 0; k < order.length; k++) {
    const unit = state.units[order[k]!]!;
    const job = unit.job;
    if (job === null) continue;
    if (job.phase !== 'to_source' && job.phase !== 'to_dest') continue;
    if (unit.at.kind !== 'node' || job.path.length !== 0) continue;

    const lane = findLaneDef(scenario, job.lane);
    if (lane === undefined) continue;
    const machineId = job.phase === 'to_source' ? lane.from : lane.to;
    const machineIdx = findMachineIndex(scenario, machineId);
    if (machineIdx < 0) continue;
    const machineDef = scenario.machines[machineIdx]!;
    if (unit.at.node !== machineDef.node) continue;
    if ((state.portBusyUntil[machineIdx] ?? 0) > state.tick) continue;

    const serviceTicks = machineDef.serviceTicks;
    const busyUntil = state.tick + serviceTicks;
    job.phase = job.phase === 'to_source' ? 'loading' : 'unloading';
    job.busyUntil = busyUntil;
    state.portBusyUntil[machineIdx] = busyUntil;
    unit.wait = 0;
    if (serviceTicks <= 0) completeService(scenario, state, unit, job);
  }
}

function completeService(scenario: Scenario, state: WorldState, unit: UnitState, job: Job): void {
  const lane = findLaneDef(scenario, job.lane);
  if (lane === undefined) return;

  if (job.phase === 'loading') {
    const sourceIdx = findMachineIndex(scenario, lane.from);
    if (sourceIdx < 0) return;
    const sourceDef = scenario.machines[sourceIdx]!;
    const outIdx = findBufferIndex(sourceDef.outputs, lane.item);
    if (outIdx < 0) return;
    const outBuffer = state.machines[sourceIdx]!.out[outIdx]!;
    outBuffer.stock -= job.qty;
    outBuffer.reserved -= job.qty;
    unit.cargo = { item: lane.item, qty: job.qty };
    job.phase = 'to_dest';
    job.busyUntil = 0;

    const destIdx = findMachineIndex(scenario, lane.to);
    const fromNode = unitPosition(scenario, unit).node;
    if (destIdx >= 0 && fromNode !== '') {
      const route = findRoute(scenario, state, fromNode, scenario.machines[destIdx]!.node);
      job.path = route === null ? [] : route.path;
    } else {
      job.path = [];
    }
    unit.wait = 0;
    return;
  }

  if (job.phase === 'unloading') {
    const destIdx = findMachineIndex(scenario, lane.to);
    if (destIdx < 0) return;
    const destDef = scenario.machines[destIdx]!;
    const inIdx = findBufferIndex(destDef.inputs, lane.item);
    if (inIdx < 0) return;
    const inBuffer = state.machines[destIdx]!.in[inIdx]!;
    inBuffer.stock += job.qty;
    inBuffer.reserved -= job.qty;
    unit.cargo = null;
    unit.job = null;
    unit.wait = 0;
    const laneIdx = findLaneIndex(scenario, job.lane);
    if (laneIdx >= 0) state.stats.laneTrips[laneIdx] = state.stats.laneTrips[laneIdx]! + 1;
  }
}

/** Tick step 9: update windows, minima, status counters and queue peaks. */
export function stepStats(scenario: Scenario, state: WorldState): void {
  const windowIndex = Math.floor(state.tick / 100);
  while (state.stats.exportsByWindow.length <= windowIndex) {
    state.stats.exportsByWindow.push(0);
  }
  let recordedExports = 0;
  for (let i = 0; i < state.stats.exportsByWindow.length; i++) {
    recordedExports += state.stats.exportsByWindow[i]!;
  }
  const newExports = state.exports - recordedExports;
  if (newExports > 0) {
    state.stats.exportsByWindow[windowIndex] =
      state.stats.exportsByWindow[windowIndex]! + newExports;
  }

  if (state.battery < state.stats.minBattery) state.stats.minBattery = state.battery;

  let stalled = 0;
  for (let i = 0; i < state.units.length; i++) {
    const unit = state.units[i]!;
    if (unit.wait > 0) stalled += 1;
    if (unit.job !== null) {
      const laneIdx = findLaneIndex(scenario, unit.job.lane);
      if (laneIdx >= 0) {
        state.stats.laneTripTicks[laneIdx] = state.stats.laneTripTicks[laneIdx]! + 1;
      }
    }
  }
  state.stats.stalledUnitTicks += stalled;

  for (let i = 0; i < scenario.machines.length; i++) {
    const status = state.machines[i]!.status;
    const counts = state.stats.machineTicks[i]!;
    if (status === 'running') counts.running += 1;
    else if (status === 'starved') counts.starved += 1;
    else if (status === 'blocked') counts.blocked += 1;
    else if (status === 'unpowered') counts.unpowered += 1;
  }

  for (let c = 0; c < scenario.crossings.length; c++) {
    const queue = crossingQueue(state, scenario.crossings[c]!.edges);
    if (queue > state.stats.crossingPeakQueue[c]!) {
      state.stats.crossingPeakQueue[c] = queue;
    }
  }
}

function replanJobPath(scenario: Scenario, state: WorldState, unit: UnitState): void {
  const job = unit.job;
  if (job === null) return;
  const target = jobTargetNode(scenario, job);
  if (target === null) return;
  const start = unitPosition(scenario, unit).node;
  if (start === '') return;
  const route = findRoute(scenario, state, start, target);
  job.path = route === null ? [] : route.path;
}

function jobTargetNode(scenario: Scenario, job: Job): string | null {
  const lane = findLaneDef(scenario, job.lane);
  if (lane === undefined) return null;
  const machineId = job.phase === 'to_source' || job.phase === 'loading' ? lane.from : lane.to;
  const machineIdx = findMachineIndex(scenario, machineId);
  return machineIdx < 0 ? null : scenario.machines[machineIdx]!.node;
}

function cancelJob(scenario: Scenario, state: WorldState, unit: UnitState): void {
  const job = unit.job;
  if (job === null) return;
  releaseReservations(scenario, state, job);
  unit.job = null;
  unit.wait = 0;
}

function releaseReservations(scenario: Scenario, state: WorldState, job: Job): void {
  const lane = findLaneDef(scenario, job.lane);
  if (lane === undefined) return;
  if (job.phase === 'to_source' || job.phase === 'loading') {
    const sourceIdx = findMachineIndex(scenario, lane.from);
    if (sourceIdx >= 0) {
      const sourceDef = scenario.machines[sourceIdx]!;
      const outIdx = findBufferIndex(sourceDef.outputs, lane.item);
      if (outIdx >= 0) state.machines[sourceIdx]!.out[outIdx]!.reserved -= job.qty;
    }
  }
  const destIdx = findMachineIndex(scenario, lane.to);
  if (destIdx >= 0) {
    const destDef = scenario.machines[destIdx]!;
    const inIdx = findBufferIndex(destDef.inputs, lane.item);
    if (inIdx >= 0) state.machines[destIdx]!.in[inIdx]!.reserved -= job.qty;
  }
}

function edgeDuration(state: WorldState, edge: EdgeDef, unit: UnitState): number {
  let factor = 0;
  if (unit.cargo !== null) {
    for (let i = 0; i < state.effects.length; i++) {
      const effect = state.effects[i]!;
      if (
        effect.kind === 'slow_loaded_units' &&
        effect.untilTick > state.tick &&
        effect.value > factor
      ) {
        factor = effect.value;
      }
    }
  }
  return factor > 0 ? edge.lengthTicks * factor : edge.lengthTicks;
}

function laneSetting(state: WorldState, laneId: string): { weight: number; minUnits: number } {
  for (let i = 0; i < state.settings.lanes.length; i++) {
    const entry = state.settings.lanes[i]!;
    if (entry.lane === laneId) return { weight: entry.weight, minUnits: entry.minUnits };
  }
  return { weight: 5, minUnits: 0 };
}

function unitPosition(scenario: Scenario, unit: UnitState): { node: string; remaining: number } {
  if (unit.at.kind === 'node') return { node: unit.at.node, remaining: 0 };
  const eIdx = findEdgeIndex(scenario, unit.at.edge);
  if (eIdx < 0) return { node: '', remaining: 0 };
  const remaining = Math.max(0, unit.at.tEnd - unit.at.t);
  return { node: scenario.edges[eIdx]!.to, remaining };
}

function unitOrderById(state: WorldState): number[] {
  const order: number[] = [];
  for (let i = 0; i < state.units.length; i++) order.push(i);
  order.sort((a, b) => {
    const idDiff = state.units[a]!.id - state.units[b]!.id;
    return idDiff !== 0 ? idDiff : a - b;
  });
  return order;
}

function unitOrderByWait(state: WorldState): number[] {
  const order: number[] = [];
  for (let i = 0; i < state.units.length; i++) order.push(i);
  order.sort((a, b) => {
    const waitDiff = state.units[b]!.wait - state.units[a]!.wait;
    if (waitDiff !== 0) return waitDiff;
    const idDiff = state.units[a]!.id - state.units[b]!.id;
    return idDiff !== 0 ? idDiff : a - b;
  });
  return order;
}
