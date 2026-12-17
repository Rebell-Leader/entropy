import type { Scenario, WorldState } from '../contracts';

/**
 * Shared pure lookups and day/battery arithmetic used by the tick steps and
 * the controller step, so the two can never drift apart.
 */

export function findMachineIndex(scenario: Scenario, id: string): number {
  for (let i = 0; i < scenario.machines.length; i++) {
    if (scenario.machines[i]!.id === id) return i;
  }
  return -1;
}

export function findEdgeIndex(scenario: Scenario, id: string): number {
  for (let i = 0; i < scenario.edges.length; i++) {
    if (scenario.edges[i]!.id === id) return i;
  }
  return -1;
}

export function findBufferIndex(buffers: { item: string }[], item: string): number {
  for (let i = 0; i < buffers.length; i++) {
    if (buffers[i]!.item === item) return i;
  }
  return -1;
}

export function findLaneDef(scenario: Scenario, id: string): Scenario['lanes'][number] | undefined {
  for (let i = 0; i < scenario.lanes.length; i++) {
    const lane = scenario.lanes[i]!;
    if (lane.id === id) return lane;
  }
  return undefined;
}

export function findLaneIndex(scenario: Scenario, id: string): number {
  for (let i = 0; i < scenario.lanes.length; i++) {
    if (scenario.lanes[i]!.id === id) return i;
  }
  return -1;
}

/** Units at a node whose next path edge belongs to the crossing. */
export function crossingQueue(state: WorldState, crossingEdges: string[]): number {
  let queue = 0;
  for (let i = 0; i < state.units.length; i++) {
    const unit = state.units[i]!;
    const job = unit.job;
    if (job === null || job.path.length === 0) continue;
    if (unit.at.kind !== 'node') continue;
    if (crossingEdges.indexOf(job.path[0]!) >= 0) queue += 1;
  }
  return queue;
}

export function unitsOnLane(state: WorldState, laneId: string): number {
  let count = 0;
  for (let i = 0; i < state.units.length; i++) {
    const job = state.units[i]!.job;
    if (job !== null && job.lane === laneId) count += 1;
  }
  return count;
}

/** Daylight and the ticks remaining until dusk and dawn (docs/04 §4 step 3). */
export function daylightInfo(
  scenario: Scenario,
  tick: number,
): { isDay: boolean; ticksToDusk: number; ticksToDawn: number } {
  const length = scenario.day.lengthTicks;
  const light = scenario.day.lightTicks;
  if (length <= 0) return { isDay: true, ticksToDusk: 0, ticksToDawn: 0 };
  const phase = tick % length;
  const isDay = phase < light;
  return {
    isDay,
    ticksToDusk: isDay ? light - phase : 0,
    ticksToDawn: isDay ? 0 : length - phase,
  };
}

export function isDaylight(scenario: Scenario, tick: number): boolean {
  return daylightInfo(scenario, tick).isDay;
}

export function batteryPercent(scenario: Scenario, state: WorldState): number {
  const cap = scenario.power.batteryCap;
  if (cap <= 0) return 0;
  return Math.floor((state.battery * 100) / cap);
}
