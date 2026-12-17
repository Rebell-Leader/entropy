import type {
  Cond,
  Decide,
  Obs,
  Policy,
  Rule,
  Scenario,
  Settings,
  WorldState,
} from '../contracts';
import { PartialSettingsSchema } from '../contracts';
import { defaultSettings } from './world';
import { findRoute } from './router';
import {
  batteryPercent,
  daylightInfo,
  findBufferIndex,
  findMachineIndex,
  unitsOnLane,
} from './lookup';

/**
 * Tick step 2 of docs/04 §4 as amended by docs/08 §3: build `Obs`, run the
 * `decide` hook every 10 ticks, validate, normalize, count faults. The sim
 * never compiles code; the host supplies the `decide` function.
 */

/** `observe(scenario, state)`: the whole information boundary (docs/08 §2). */
export function observe(scenario: Scenario, state: WorldState): Obs {
  const day = daylightInfo(scenario, state.tick);

  const crossings: Obs['crossings'] = {};
  for (let c = 0; c < scenario.crossings.length; c++) {
    const crossing = scenario.crossings[c]!;
    const open = state.crossingOpen[c] !== false;
    crossings[crossing.id] = {
      open,
      queue: crossingQueue(state, crossing.edges),
      reopensIn: open ? 0 : reopensInTicks(state, crossing.id),
    };
  }

  const machines: Obs['machines'] = {};
  for (let i = 0; i < scenario.machines.length; i++) {
    const def = scenario.machines[i]!;
    const machine = state.machines[i]!;
    const inRecord: Record<string, number> = {};
    for (let b = 0; b < machine.in.length; b++) {
      inRecord[machine.in[b]!.item] = machine.in[b]!.stock;
    }
    const outRecord: Record<string, number> = {};
    for (let b = 0; b < machine.out.length; b++) {
      outRecord[machine.out[b]!.item] = machine.out[b]!.stock;
    }
    machines[def.id] = {
      status: machine.status,
      enabled: machine.enabled,
      in: inRecord,
      out: outRecord,
    };
  }

  const lanes: Obs['lanes'] = {};
  for (let j = 0; j < scenario.lanes.length; j++) {
    const lane = scenario.lanes[j]!;
    lanes[lane.id] = {
      units: unitsOnLane(state, lane.id),
      ready: laneReadyQty(scenario, state, lane),
      travelTicks: laneTravelTicks(scenario, state, lane),
    };
  }

  const effects: Obs['effects'] = [];
  for (let i = 0; i < state.effects.length; i++) {
    const effect = state.effects[i]!;
    effects.push({
      kind: effect.kind,
      target: effect.target,
      remainingTicks: Math.max(0, effect.untilTick - state.tick),
    });
  }

  const obs: Obs = {
    tick: state.tick,
    isDay: day.isDay,
    ticksToDusk: day.ticksToDusk,
    ticksToDawn: day.ticksToDawn,
    batteryPct: batteryPercent(scenario, state),
    fleet: state.units.length,
    idleUnits: idleUnitCount(state),
    crossings,
    machines,
    lanes,
    effects,
    last: structuredClone(state.settings),
  };
  return deepFreeze(obs);
}

/** Tick step 2: run the decide hook on cadence, validate and normalize. */
export function stepController(scenario: Scenario, state: WorldState, decide: Decide): void {
  if (state.tick % 10 !== 0) return;

  const obs = observe(scenario, state);
  let result: unknown;
  try {
    result = decide(obs);
  } catch {
    state.controllerFaults += 1;
    return;
  }

  const settings = settingsFromResult(scenario, state.units.length, result);
  if (settings === null) {
    state.controllerFaults += 1;
    return;
  }
  state.settings = settings;
}

/**
 * `policyController(policy)`: a `Policy` as a built-in `decide` (docs/08 §2).
 * Base first, then each rule whose conditions all hold, in order, later
 * rules overriding; `set.lanes` overrides per lane, other fields replace
 * whole. The result goes through the same engine validation path.
 */
export function policyController(policy: Policy): Decide {
  return (obs: Obs): Settings => {
    const settings: Settings = structuredClone(policy.base);
    for (let r = 0; r < policy.rules.length; r++) {
      const rule = policy.rules[r]!;
      if (!ruleHolds(obs, rule)) continue;
      applyRuleSet(settings, rule.set);
    }
    return settings;
  };
}

/**
 * Merge a controller result over the scenario defaults, validate and
 * normalize it (docs/08 §2, docs/04 §6). Returns null for a fault.
 */
export function settingsFromResult(
  scenario: Scenario,
  fleetSize: number,
  result: unknown,
): Settings | null {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) return null;
  const parsed = PartialSettingsSchema.safeParse(result);
  if (!parsed.success) return null;
  const partial = parsed.data;

  const merged: Settings = defaultSettings(scenario);

  if (partial.lanes !== undefined) {
    const seenLane: boolean[] = [];
    for (let j = 0; j < scenario.lanes.length; j++) seenLane.push(false);
    for (let k = 0; k < partial.lanes.length; k++) {
      const entry = partial.lanes[k]!;
      let idx = -1;
      for (let j = 0; j < scenario.lanes.length; j++) {
        if (scenario.lanes[j]!.id === entry.lane) {
          idx = j;
          break;
        }
      }
      if (idx < 0 || seenLane[idx]) return null;
      seenLane[idx] = true;
      merged.lanes[idx] = { lane: entry.lane, weight: entry.weight, minUnits: entry.minUnits };
    }
  }

  if (partial.powerOrder !== undefined) {
    const seenMachine: boolean[] = [];
    for (let i = 0; i < scenario.machines.length; i++) seenMachine.push(false);
    const order: string[] = [];
    for (let k = 0; k < partial.powerOrder.length; k++) {
      const id = partial.powerOrder[k]!;
      const idx = findMachineIndex(scenario, id);
      if (idx < 0 || seenMachine[idx]) return null;
      seenMachine[idx] = true;
      order.push(id);
    }
    for (let i = 0; i < scenario.machines.length; i++) {
      if (!seenMachine[i]) order.push(scenario.machines[i]!.id);
    }
    merged.powerOrder = order;
  }

  if (partial.backup !== undefined) merged.backup = { ...partial.backup };
  if (partial.routing !== undefined) merged.routing = partial.routing;

  if (partial.avoid !== undefined) {
    const seenCrossing: boolean[] = [];
    for (let c = 0; c < scenario.crossings.length; c++) seenCrossing.push(false);
    const avoid: string[] = [];
    for (let k = 0; k < partial.avoid.length; k++) {
      const id = partial.avoid[k]!;
      let idx = -1;
      for (let c = 0; c < scenario.crossings.length; c++) {
        if (scenario.crossings[c]!.id === id) {
          idx = c;
          break;
        }
      }
      if (idx < 0 || seenCrossing[idx]) return null;
      seenCrossing[idx] = true;
      avoid.push(id);
    }
    merged.avoid = avoid;
  }

  let minUnitsSum = 0;
  for (let j = 0; j < merged.lanes.length; j++) {
    minUnitsSum += merged.lanes[j]!.minUnits;
  }
  if (minUnitsSum > fleetSize) return null;

  return merged;
}

function idleUnitCount(state: WorldState): number {
  let idle = 0;
  for (let i = 0; i < state.units.length; i++) {
    const unit = state.units[i]!;
    if (unit.job === null && unit.cargo === null) idle += 1;
  }
  return idle;
}

function crossingQueue(state: WorldState, crossingEdges: string[]): number {
  let queue = 0;
  for (let i = 0; i < state.units.length; i++) {
    const unit = state.units[i]!;
    const job = unit.job;
    if (job === null || job.path.length === 0) continue;
    if (unit.at.kind !== 'node') continue;
    if (containsEdge(crossingEdges, job.path[0]!)) queue += 1;
  }
  return queue;
}

function reopensInTicks(state: WorldState, crossingId: string): number {
  let soonest = 0;
  for (let i = 0; i < state.effects.length; i++) {
    const effect = state.effects[i]!;
    if (effect.kind !== 'close_crossing' || effect.target !== crossingId) continue;
    if (effect.untilTick <= state.tick) continue;
    const remaining = effect.untilTick - state.tick;
    if (soonest === 0 || remaining < soonest) soonest = remaining;
  }
  return soonest;
}

function laneReadyQty(
  scenario: Scenario,
  state: WorldState,
  lane: Scenario['lanes'][number],
): number {
  const sourceIdx = findMachineIndex(scenario, lane.from);
  const destIdx = findMachineIndex(scenario, lane.to);
  if (sourceIdx < 0 || destIdx < 0) return 0;
  const sourceDef = scenario.machines[sourceIdx]!;
  const destDef = scenario.machines[destIdx]!;
  const outIdx = findBufferIndex(sourceDef.outputs, lane.item);
  const inIdx = findBufferIndex(destDef.inputs, lane.item);
  if (outIdx < 0 || inIdx < 0) return 0;

  const outBuffer = state.machines[sourceIdx]!.out[outIdx]!;
  const inBuffer = state.machines[destIdx]!.in[inIdx]!;
  const qty = Math.min(
    scenario.fleet.cargoCap,
    outBuffer.stock - outBuffer.reserved,
    destDef.bufferCap - inBuffer.stock - inBuffer.reserved,
  );
  return qty < 0 ? 0 : qty;
}

function laneTravelTicks(
  scenario: Scenario,
  state: WorldState,
  lane: Scenario['lanes'][number],
): number {
  const sourceIdx = findMachineIndex(scenario, lane.from);
  const destIdx = findMachineIndex(scenario, lane.to);
  if (sourceIdx < 0 || destIdx < 0) return -1;

  // Plain shortest path over open edges, ignoring routing settings: travel
  // times are static catalog data (docs/04 §9).
  const plain: WorldState = {
    ...state,
    settings: { ...state.settings, routing: 'shortest', avoid: [] },
  };
  const route = findRoute(scenario, plain, scenario.machines[sourceIdx]!.node, scenario.machines[destIdx]!.node);
  return route === null ? -1 : route.cost;
}

function ruleHolds(obs: Obs, rule: Rule): boolean {
  for (let c = 0; c < rule.when.length; c++) {
    if (!condHolds(obs, rule.when[c]!)) return false;
  }
  return true;
}

function condHolds(obs: Obs, cond: Cond): boolean {
  const value = sensorValue(obs, cond.sensor);
  if (value === null) return false;
  switch (cond.op) {
    case '<':
      return value < cond.value;
    case '<=':
      return value <= cond.value;
    case '>':
      return value > cond.value;
    case '>=':
      return value >= cond.value;
    case '==':
      return value === cond.value;
  }
}

function sensorValue(obs: Obs, sensor: string): number | null {
  if (sensor === 'battery_pct') return obs.batteryPct;
  if (sensor === 'is_day') return obs.isDay ? 1 : 0;
  if (sensor === 'idle_units') return obs.idleUnits;
  if (sensor.startsWith('open.')) {
    const crossing = obs.crossings[sensor.slice(5)];
    if (crossing === undefined) return null;
    return crossing.open ? 1 : 0;
  }
  if (sensor.startsWith('queue.')) {
    const crossing = obs.crossings[sensor.slice(6)];
    if (crossing === undefined) return null;
    return crossing.queue;
  }
  if (sensor.startsWith('in.')) return bufferSensorValue(obs, sensor.slice(3), 'in');
  if (sensor.startsWith('out.')) return bufferSensorValue(obs, sensor.slice(4), 'out');
  return null;
}

function bufferSensorValue(
  obs: Obs,
  machineAndItem: string,
  side: 'in' | 'out',
): number | null {
  const dot = machineAndItem.indexOf('.');
  if (dot < 0) return null;
  const machineId = machineAndItem.slice(0, dot);
  const item = machineAndItem.slice(dot + 1);
  const machine = obs.machines[machineId];
  if (machine === undefined) return null;
  const value = machine[side][item];
  return value === undefined ? null : value;
}

function applyRuleSet(settings: Settings, set: Partial<Settings>): void {
  if (set.lanes !== undefined) {
    for (let k = 0; k < set.lanes.length; k++) {
      const entry = set.lanes[k]!;
      let found = false;
      for (let j = 0; j < settings.lanes.length; j++) {
        if (settings.lanes[j]!.lane === entry.lane) {
          settings.lanes[j] = { lane: entry.lane, weight: entry.weight, minUnits: entry.minUnits };
          found = true;
          break;
        }
      }
      if (!found) settings.lanes.push({ lane: entry.lane, weight: entry.weight, minUnits: entry.minUnits });
    }
  }
  if (set.powerOrder !== undefined) settings.powerOrder = set.powerOrder.slice();
  if (set.backup !== undefined) settings.backup = { ...set.backup };
  if (set.routing !== undefined) settings.routing = set.routing;
  if (set.avoid !== undefined) settings.avoid = set.avoid.slice();
}

function containsEdge(edges: string[], edgeId: string): boolean {
  for (let i = 0; i < edges.length; i++) {
    if (edges[i] === edgeId) return true;
  }
  return false;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) deepFreeze(record[key]);
    Object.freeze(value);
  }
  return value;
}
