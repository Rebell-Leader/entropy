import type { Cond, Policy, Rule, Scenario, Settings } from '../contracts';
import { normalizeSeed, xorshift32 } from '../sim';

const OPS: Cond['op'][] = ['<', '<=', '>', '>=', '=='];

interface Rng {
  nextInt(min: number, max: number): number;
  pick<T>(items: T[]): T;
}

function makeRng(seed: number): Rng {
  let state = normalizeSeed(seed);
  const nextInt = (min: number, max: number): number => {
    if (max <= min) return min;
    state = xorshift32(state);
    return min + (state % (max - min + 1));
  };
  return {
    nextInt,
    pick<T>(items: T[]): T {
      return items[nextInt(0, items.length - 1)]!;
    },
  };
}

/** Numeric and structural mutation of a valid Policy. Deterministic for a seed. */
export function mutatePolicy(policy: Policy, scenario: Scenario, seed: number): Policy {
  const original = normalizePolicy(policy, scenario);
  const mutated = structuredClone(original);
  const rng = makeRng(seed);
  const kind = rng.pick(applicableKinds(mutated, scenario));
  applyMutation(kind, mutated, scenario, rng);

  const normalized = normalizePolicy(mutated, scenario);
  if (JSON.stringify(normalized) === JSON.stringify(original)) {
    normalized.base.routing =
      normalized.base.routing === 'shortest' ? 'least_congested' : 'shortest';
  }
  return normalized;
}

/** Normalize a policy to scenario ids, bounds and semantic validity (docs/04 §6). */
export function normalizePolicy(policy: Policy, scenario: Scenario): Policy {
  const source = structuredClone(policy);
  const base = normalizeSettings(source.base, scenario);
  const maxRules = Math.min(6, scenario.limits.maxRules);
  const rules: Rule[] = [];
  const rawRules = Array.isArray(source.rules) ? source.rules : [];
  for (let i = 0; i < rawRules.length && rules.length < maxRules; i++) {
    const raw = rawRules[i]!;
    const set = normalizePartialSettings(raw.set ?? {}, scenario);
    enforceRuleMinUnits(base, set, scenario.fleet.haulers);
    rules.push({
      note: typeof raw.note === 'string' ? raw.note.slice(0, 80) : '',
      when: normalizeConditions(raw.when, scenario),
      set,
    });
  }
  return {
    v: 1,
    name: typeof source.name === 'string' ? source.name.slice(0, 40) : 'policy',
    base,
    rules,
  };
}

function normalizeSettings(settings: Settings, scenario: Scenario): Settings {
  const rawLanes = Array.isArray(settings?.lanes) ? settings.lanes : [];
  const lanes: Settings['lanes'] = [];
  for (let i = 0; i < scenario.lanes.length; i++) {
    const lane = scenario.lanes[i]!;
    const entry = rawLanes.find((candidate) => candidate.lane === lane.id);
    lanes.push({
      lane: lane.id,
      weight: entry ? clampInt(entry.weight, 0, 10, 5) : 5,
      minUnits: entry ? clampInt(entry.minUnits, 0, scenario.fleet.haulers, 0) : 0,
    });
  }
  enforceBaseMinUnits(lanes, scenario.fleet.haulers);

  const rawOrder = Array.isArray(settings?.powerOrder) ? settings.powerOrder : [];
  const powerOrder: string[] = [];
  for (let i = 0; i < rawOrder.length; i++) {
    const id = rawOrder[i]!;
    if (hasMachine(scenario, id) && powerOrder.indexOf(id) < 0) powerOrder.push(id);
  }
  for (let i = 0; i < scenario.machines.length; i++) {
    const id = scenario.machines[i]!.id;
    if (powerOrder.indexOf(id) < 0) powerOrder.push(id);
  }

  const backup = {
    enabled: settings?.backup?.enabled === true,
    minBatteryPct: clampInt(settings?.backup?.minBatteryPct, 0, 100, 0),
  };
  const routing: Settings['routing'] =
    settings?.routing === 'least_congested' ? 'least_congested' : 'shortest';

  const rawAvoid = Array.isArray(settings?.avoid) ? settings.avoid : [];
  const avoid: string[] = [];
  for (let c = 0; c < scenario.crossings.length; c++) {
    const id = scenario.crossings[c]!.id;
    if (rawAvoid.indexOf(id) >= 0) avoid.push(id);
  }

  return { lanes, powerOrder, backup, routing, avoid };
}

function normalizePartialSettings(
  settings: Partial<Settings>,
  scenario: Scenario,
): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (Array.isArray(settings.lanes)) {
    const lanes: Settings['lanes'] = [];
    for (let i = 0; i < settings.lanes.length; i++) {
      const entry = settings.lanes[i]!;
      if (!hasLane(scenario, entry.lane)) continue;
      if (lanes.some((existing) => existing.lane === entry.lane)) continue;
      lanes.push({
        lane: entry.lane,
        weight: clampInt(entry.weight, 0, 10, 5),
        minUnits: clampInt(entry.minUnits, 0, scenario.fleet.haulers, 0),
      });
    }
    out.lanes = lanes;
  }
  if (Array.isArray(settings.powerOrder)) {
    const order: string[] = [];
    for (let i = 0; i < settings.powerOrder.length; i++) {
      const id = settings.powerOrder[i]!;
      if (hasMachine(scenario, id) && order.indexOf(id) < 0) order.push(id);
    }
    out.powerOrder = order;
  }
  if (settings.backup !== undefined) {
    out.backup = {
      enabled: settings.backup.enabled === true,
      minBatteryPct: clampInt(settings.backup.minBatteryPct, 0, 100, 0),
    };
  }
  if (settings.routing !== undefined) {
    out.routing = settings.routing === 'least_congested' ? 'least_congested' : 'shortest';
  }
  if (Array.isArray(settings.avoid)) {
    const avoid: string[] = [];
    for (let i = 0; i < settings.avoid.length; i++) {
      const id = settings.avoid[i]!;
      if (hasCrossing(scenario, id) && avoid.indexOf(id) < 0) avoid.push(id);
    }
    out.avoid = avoid;
  }
  return out;
}

function normalizeConditions(when: unknown, scenario: Scenario): Cond[] {
  const sensors = scenarioSensors(scenario);
  const maxConds = Math.min(3, scenario.limits.maxConds);
  const out: Cond[] = [];
  if (Array.isArray(when)) {
    for (let i = 0; i < when.length && out.length < maxConds; i++) {
      const raw = when[i] as Partial<Cond> | undefined;
      if (raw === undefined || typeof raw.sensor !== 'string') continue;
      if (sensors.indexOf(raw.sensor) < 0) continue;
      const op = OPS.indexOf(raw.op as Cond['op']) >= 0 ? (raw.op as Cond['op']) : '>=';
      out.push({
        sensor: raw.sensor,
        op,
        value: toInt(raw.value, 0),
      });
    }
  }
  if (out.length === 0) {
    out.push({ sensor: 'battery_pct', op: '>=', value: 0 });
  }
  return out;
}

function enforceBaseMinUnits(lanes: Settings['lanes'], fleetSize: number): void {
  let sum = 0;
  for (let i = 0; i < lanes.length; i++) sum += lanes[i]!.minUnits;
  for (let i = lanes.length - 1; i >= 0 && sum > fleetSize; i--) {
    const lane = lanes[i]!;
    const excess = sum - fleetSize;
    const reduce = Math.min(excess, lane.minUnits);
    lane.minUnits -= reduce;
    sum -= reduce;
  }
}

function enforceRuleMinUnits(
  base: Settings,
  set: Partial<Settings>,
  fleetSize: number,
): void {
  if (set.lanes === undefined) return;
  let sum = effectiveMinUnitsSum(base, set.lanes);
  for (let i = set.lanes.length - 1; i >= 0 && sum > fleetSize; i--) {
    const entry = set.lanes[i]!;
    const excess = sum - fleetSize;
    const reduce = Math.min(excess, entry.minUnits);
    entry.minUnits -= reduce;
    sum -= reduce;
  }
}

function effectiveMinUnitsSum(
  base: Settings,
  overrides: Settings['lanes'],
): number {
  const values: number[] = [];
  for (let i = 0; i < base.lanes.length; i++) values.push(base.lanes[i]!.minUnits);
  for (let i = 0; i < overrides.length; i++) {
    const entry = overrides[i]!;
    for (let j = 0; j < base.lanes.length; j++) {
      if (base.lanes[j]!.lane === entry.lane) {
        values[j] = entry.minUnits;
        break;
      }
    }
  }
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i]!;
  return sum;
}

type MutationKind =
  | 'laneWeight'
  | 'laneMinUnits'
  | 'backupThreshold'
  | 'toggleBackup'
  | 'toggleRouting'
  | 'conditionValue'
  | 'conditionSensor'
  | 'addRule'
  | 'removeRule'
  | 'swapPowerOrder'
  | 'toggleAvoid'
  | 'ruleLaneOverride'
  | 'ruleRemoveLaneOverride';

function applicableKinds(policy: Policy, scenario: Scenario): MutationKind[] {
  const kinds: MutationKind[] = [
    'laneWeight',
    'laneMinUnits',
    'backupThreshold',
    'toggleBackup',
    'toggleRouting',
  ];
  if (policy.base.powerOrder.length > 1) kinds.push('swapPowerOrder');
  if (scenario.crossings.length > 0) kinds.push('toggleAvoid');
  if (policy.rules.length > 0) {
    kinds.push('conditionValue', 'conditionSensor', 'removeRule', 'ruleLaneOverride');
    if (policy.rules.some((rule) => (rule.set.lanes?.length ?? 0) > 0)) {
      kinds.push('ruleRemoveLaneOverride');
    }
  }
  if (policy.rules.length < Math.min(6, scenario.limits.maxRules)) kinds.push('addRule');
  return kinds;
}

function applyMutation(
  kind: MutationKind,
  policy: Policy,
  scenario: Scenario,
  rng: Rng,
): void {
  switch (kind) {
    case 'laneWeight':
      mutateLaneWeight(policy, rng);
      return;
    case 'laneMinUnits':
      mutateLaneMinUnits(policy, scenario, rng);
      return;
    case 'backupThreshold':
      mutateBackupThreshold(policy, rng);
      return;
    case 'toggleBackup':
      toggleBackup(policy, rng);
      return;
    case 'toggleRouting':
      toggleRouting(policy, rng);
      return;
    case 'conditionValue':
      mutateConditionValue(policy, scenario, rng);
      return;
    case 'conditionSensor':
      mutateConditionSensor(policy, scenario, rng);
      return;
    case 'addRule':
      addRule(policy, scenario, rng);
      return;
    case 'removeRule':
      policy.rules.splice(rng.nextInt(0, policy.rules.length - 1), 1);
      return;
    case 'swapPowerOrder':
      swapPowerOrder(policy, rng);
      return;
    case 'toggleAvoid':
      toggleAvoid(policy, scenario, rng);
      return;
    case 'ruleLaneOverride':
      mutateRuleLaneOverride(policy, scenario, rng);
      return;
    case 'ruleRemoveLaneOverride':
      removeRuleLaneOverride(policy, rng);
      return;
  }
}

interface LaneCandidate {
  ruleIndex: number | null;
  index: number;
}

function laneCandidates(policy: Policy): LaneCandidate[] {
  const candidates: LaneCandidate[] = [];
  for (let i = 0; i < policy.base.lanes.length; i++) {
    candidates.push({ ruleIndex: null, index: i });
  }
  for (let r = 0; r < policy.rules.length; r++) {
    const lanes = policy.rules[r]!.set.lanes;
    if (lanes === undefined) continue;
    for (let i = 0; i < lanes.length; i++) candidates.push({ ruleIndex: r, index: i });
  }
  return candidates;
}

function laneArrayFor(policy: Policy, candidate: LaneCandidate): Settings['lanes'] {
  return candidate.ruleIndex === null
    ? policy.base.lanes
    : policy.rules[candidate.ruleIndex]!.set.lanes!;
}

function mutateLaneWeight(policy: Policy, rng: Rng): void {
  const candidates = laneCandidates(policy);
  if (candidates.length === 0) return;
  const candidate = rng.pick(candidates);
  const entry = laneArrayFor(policy, candidate)[candidate.index]!;
  const delta = rng.pick([-3, -2, -1, 1, 2, 3]);
  let weight = clampInt(entry.weight + delta, 0, 10, 5);
  if (weight === entry.weight) weight = entry.weight === 0 ? 1 : entry.weight - 1;
  entry.weight = weight;
}

function mutateLaneMinUnits(policy: Policy, scenario: Scenario, rng: Rng): void {
  const candidates = laneCandidates(policy);
  if (candidates.length === 0) return;
  const candidate = rng.pick(candidates);
  const array = laneArrayFor(policy, candidate);
  const entry = array[candidate.index]!;
  let maxAllowed: number;
  if (candidate.ruleIndex === null) {
    let others = 0;
    for (let i = 0; i < policy.base.lanes.length; i++) {
      if (i !== candidate.index) others += policy.base.lanes[i]!.minUnits;
    }
    maxAllowed = Math.max(0, scenario.fleet.haulers - others);
  } else {
    const overrides = policy.rules[candidate.ruleIndex]!.set.lanes!;
    let others = 0;
    for (let i = 0; i < policy.base.lanes.length; i++) {
      const baseLane = policy.base.lanes[i]!;
      if (baseLane.lane === entry.lane) continue;
      let value = baseLane.minUnits;
      for (let k = 0; k < overrides.length; k++) {
        if (overrides[k]!.lane === baseLane.lane) {
          value = overrides[k]!.minUnits;
          break;
        }
      }
      others += value;
    }
    maxAllowed = Math.max(0, scenario.fleet.haulers - others);
  }
  const delta = rng.pick([-2, -1, 1, 2]);
  let minUnits = clampInt(entry.minUnits + delta, 0, maxAllowed, 0);
  if (minUnits === entry.minUnits) minUnits = entry.minUnits === 0 ? 1 : entry.minUnits - 1;
  entry.minUnits = Math.min(minUnits, maxAllowed);
}

function mutateBackupThreshold(policy: Policy, rng: Rng): void {
  const targets: { backup: Settings['backup'] }[] = [{ backup: policy.base.backup }];
  for (let r = 0; r < policy.rules.length; r++) {
    const backup = policy.rules[r]!.set.backup;
    if (backup !== undefined) targets.push({ backup });
  }
  const target = rng.pick(targets).backup;
  const delta = rng.pick([-20, -10, -5, 5, 10, 20]);
  let value = clampInt(target.minBatteryPct + delta, 0, 100, 0);
  if (value === target.minBatteryPct) value = (target.minBatteryPct + 25) % 101;
  target.minBatteryPct = value;
}

function toggleBackup(policy: Policy, rng: Rng): void {
  const targets: { backup: Settings['backup'] }[] = [{ backup: policy.base.backup }];
  for (let r = 0; r < policy.rules.length; r++) {
    const backup = policy.rules[r]!.set.backup;
    if (backup !== undefined) targets.push({ backup });
  }
  const target = rng.pick(targets).backup;
  target.enabled = !target.enabled;
}

function toggleRouting(policy: Policy, rng: Rng): void {
  const targets: { set: Partial<Settings> }[] = [{ set: policy.base }];
  for (let r = 0; r < policy.rules.length; r++) {
    if (policy.rules[r]!.set.routing !== undefined) {
      targets.push({ set: policy.rules[r]!.set });
    }
  }
  const set = rng.pick(targets).set;
  set.routing = set.routing === 'least_congested' ? 'shortest' : 'least_congested';
}

interface CondRef {
  ruleIndex: number;
  condIndex: number;
}

function conditionRefs(policy: Policy): CondRef[] {
  const refs: CondRef[] = [];
  for (let r = 0; r < policy.rules.length; r++) {
    const when = policy.rules[r]!.when;
    for (let c = 0; c < when.length; c++) refs.push({ ruleIndex: r, condIndex: c });
  }
  return refs;
}

function mutateConditionValue(policy: Policy, scenario: Scenario, rng: Rng): void {
  const refs = conditionRefs(policy);
  if (refs.length === 0) return;
  const ref = rng.pick(refs);
  const cond = policy.rules[ref.ruleIndex]!.when[ref.condIndex]!;
  const range = sensorRange(cond.sensor, scenario);
  const delta = rng.pick([-20, -10, -5, -1, 1, 5, 10, 20]);
  let value = clampInt(cond.value + delta, range.min, range.max, range.min);
  if (value === cond.value) {
    const span = range.max - range.min + 1;
    value = range.min + ((cond.value - range.min + 1) % span);
  }
  cond.value = value;
}

function mutateConditionSensor(policy: Policy, scenario: Scenario, rng: Rng): void {
  const refs = conditionRefs(policy);
  if (refs.length === 0) return;
  const ref = rng.pick(refs);
  const cond = policy.rules[ref.ruleIndex]!.when[ref.condIndex]!;
  const sensors = scenarioSensors(scenario);
  if (sensors.length === 0) return;
  let sensor = rng.pick(sensors);
  if (sensors.length > 1 && sensor === cond.sensor) {
    const idx = sensors.indexOf(sensor);
    sensor = sensors[(idx + 1) % sensors.length]!;
  }
  const range = sensorRange(sensor, scenario);
  cond.sensor = sensor;
  cond.op = rng.pick(OPS);
  cond.value = rng.nextInt(range.min, range.max);
}

function addRule(policy: Policy, scenario: Scenario, rng: Rng): void {
  const maxConds = Math.min(3, scenario.limits.maxConds);
  const sensors = scenarioSensors(scenario);
  const when: Cond[] = [];
  const count = rng.nextInt(1, Math.max(1, maxConds));
  for (let i = 0; i < count; i++) {
    const sensor = sensors.length > 0 ? rng.pick(sensors) : 'battery_pct';
    const range = sensorRange(sensor, scenario);
    when.push({
      sensor,
      op: rng.pick(OPS),
      value: rng.nextInt(range.min, range.max),
    });
  }
  const set = randomPartialSet(scenario, rng);
  policy.rules.push({
    note: `mutation ${rng.nextInt(1, 999999)}`,
    when,
    set,
  });
}

function randomPartialSet(scenario: Scenario, rng: Rng): Partial<Settings> {
  const variant = rng.nextInt(0, 5);
  if (variant === 0) {
    return {
      backup: {
        enabled: rng.nextInt(0, 1) === 1,
        minBatteryPct: rng.nextInt(0, 100),
      },
    };
  }
  if (variant === 1) {
    return { routing: rng.nextInt(0, 1) === 0 ? 'shortest' : 'least_congested' };
  }
  if (variant === 2 && scenario.lanes.length > 0) {
    const lane = rng.pick(scenario.lanes).id;
    return {
      lanes: [{ lane, weight: rng.nextInt(0, 10), minUnits: rng.nextInt(0, 1) }],
    };
  }
  if (variant === 3 && scenario.crossings.length > 0) {
    return { avoid: [rng.pick(scenario.crossings).id] };
  }
  if (variant === 4 && scenario.machines.length > 1) {
    const order = scenario.machines.map((machine) => machine.id);
    const a = rng.nextInt(0, order.length - 1);
    let b = rng.nextInt(0, order.length - 1);
    if (a === b) b = (b + 1) % order.length;
    const tmp = order[a]!;
    order[a] = order[b]!;
    order[b] = tmp;
    return { powerOrder: order };
  }
  return {};
}

function swapPowerOrder(policy: Policy, rng: Rng): void {
  const arrays: string[][] = [policy.base.powerOrder];
  for (let r = 0; r < policy.rules.length; r++) {
    const order = policy.rules[r]!.set.powerOrder;
    if (order !== undefined && order.length > 1) arrays.push(order);
  }
  const order = rng.pick(arrays);
  if (order.length < 2) return;
  const a = rng.nextInt(0, order.length - 1);
  let b = rng.nextInt(0, order.length - 1);
  if (a === b) b = (b + 1) % order.length;
  const tmp = order[a]!;
  order[a] = order[b]!;
  order[b] = tmp;
}

function toggleAvoid(policy: Policy, scenario: Scenario, rng: Rng): void {
  if (scenario.crossings.length === 0) return;
  const arrays: string[][] = [policy.base.avoid];
  for (let r = 0; r < policy.rules.length; r++) {
    const avoid = policy.rules[r]!.set.avoid;
    if (avoid !== undefined) arrays.push(avoid);
  }
  const avoid = rng.pick(arrays);
  const crossing = rng.pick(scenario.crossings).id;
  const idx = avoid.indexOf(crossing);
  if (idx >= 0) avoid.splice(idx, 1);
  else avoid.push(crossing);
}

function mutateRuleLaneOverride(policy: Policy, scenario: Scenario, rng: Rng): void {
  if (policy.rules.length === 0 || scenario.lanes.length === 0) return;
  const rule = policy.rules[rng.nextInt(0, policy.rules.length - 1)]!;
  if (rule.set.lanes === undefined) rule.set.lanes = [];
  const lane = rng.pick(scenario.lanes).id;
  const existing = rule.set.lanes.find((entry) => entry.lane === lane);
  if (existing !== undefined) {
    existing.weight = (existing.weight + 1 + rng.nextInt(0, 9)) % 11;
    existing.minUnits = rng.nextInt(0, 1);
  } else {
    rule.set.lanes.push({
      lane,
      weight: rng.nextInt(0, 10),
      minUnits: rng.nextInt(0, 1),
    });
  }
}

function removeRuleLaneOverride(policy: Policy, rng: Rng): void {
  const indices: number[] = [];
  for (let r = 0; r < policy.rules.length; r++) {
    if ((policy.rules[r]!.set.lanes?.length ?? 0) > 0) indices.push(r);
  }
  if (indices.length === 0) return;
  const rule = policy.rules[rng.pick(indices)]!;
  const lanes = rule.set.lanes!;
  lanes.splice(rng.nextInt(0, lanes.length - 1), 1);
}

function scenarioSensors(scenario: Scenario): string[] {
  const sensors = ['battery_pct', 'is_day', 'idle_units'];
  const add = (sensor: string): void => {
    if (sensors.indexOf(sensor) < 0) sensors.push(sensor);
  };
  for (let c = 0; c < scenario.crossings.length; c++) {
    const id = scenario.crossings[c]!.id;
    add(`open.${id}`);
    add(`queue.${id}`);
  }
  for (let m = 0; m < scenario.machines.length; m++) {
    const machine = scenario.machines[m]!;
    for (let i = 0; i < machine.inputs.length; i++) {
      add(`in.${machine.id}.${machine.inputs[i]!.item}`);
    }
    for (let i = 0; i < machine.outputs.length; i++) {
      add(`out.${machine.id}.${machine.outputs[i]!.item}`);
    }
  }
  return sensors;
}

function sensorRange(sensor: string, scenario: Scenario): { min: number; max: number } {
  if (sensor === 'battery_pct') return { min: 0, max: 100 };
  if (sensor === 'is_day') return { min: 0, max: 1 };
  if (sensor === 'idle_units') return { min: 0, max: scenario.fleet.haulers };
  if (sensor.startsWith('open.')) return { min: 0, max: 1 };
  if (sensor.startsWith('queue.')) return { min: 0, max: 10 };
  if (sensor.startsWith('in.') || sensor.startsWith('out.')) {
    let maxCap = 12;
    for (let m = 0; m < scenario.machines.length; m++) {
      if (scenario.machines[m]!.bufferCap > maxCap) {
        maxCap = scenario.machines[m]!.bufferCap;
      }
    }
    return { min: 0, max: maxCap };
  }
  return { min: 0, max: 100 };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = toInt(value, fallback);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function toInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.trunc(value);
}

function hasLane(scenario: Scenario, id: string): boolean {
  for (let i = 0; i < scenario.lanes.length; i++) {
    if (scenario.lanes[i]!.id === id) return true;
  }
  return false;
}

function hasMachine(scenario: Scenario, id: string): boolean {
  for (let i = 0; i < scenario.machines.length; i++) {
    if (scenario.machines[i]!.id === id) return true;
  }
  return false;
}

function hasCrossing(scenario: Scenario, id: string): boolean {
  for (let i = 0; i < scenario.crossings.length; i++) {
    if (scenario.crossings[i]!.id === id) return true;
  }
  return false;
}
