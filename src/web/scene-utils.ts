import type { Item, Scenario, UnitState, WorldState } from '../contracts';

const ITEM_COLORS: Record<Item, string> = {
  iron_ore: '#94a3b8',
  copper_ore: '#f9734a',
  plate: '#f5c451',
  wire: '#e879f9',
  gear: '#60a5fa',
  module: '#34d399',
};

const STATUS_COLORS: Record<string, string> = {
  running: '#34d399',
  starved: '#fbbf24',
  blocked: '#f87171',
  unpowered: '#64748b',
  disabled: '#334155',
};

export function cargoColor(item: string | null): string {
  if (item === null) return '#e2e8f0';
  return ITEM_COLORS[item as Item] ?? '#f472b6';
}

export function machineStatusColor(status: string): string {
  return STATUS_COLORS[status] ?? '#475569';
}

export function gridToWorld(scenario: Scenario, x: number, y: number): [number, number] {
  return [x - scenario.grid.w / 2, y - scenario.grid.h / 2];
}

export function unitPositionAt(
  scenario: Scenario,
  state: WorldState,
  unit: UnitState,
): { x: number; z: number } {
  const at = unit.at;
  if (at.kind === 'node') {
    const node = scenario.nodes.find((candidate) => candidate.id === at.node);
    if (node === undefined) return { x: 0, z: 0 };
    const [x, z] = gridToWorld(scenario, node.x, node.y);
    return { x, z };
  }
  const edge = scenario.edges.find((candidate) => candidate.id === at.edge);
  if (edge === undefined) return { x: 0, z: 0 };
  const from = scenario.nodes.find((candidate) => candidate.id === edge.from);
  const to = scenario.nodes.find((candidate) => candidate.id === edge.to);
  if (from === undefined || to === undefined) return { x: 0, z: 0 };
  const ratio = Math.min(1, Math.max(0, at.t / Math.max(1, at.tEnd)));
  const gx = from.x + (to.x - from.x) * ratio;
  const gy = from.y + (to.y - from.y) * ratio;
  const [x, z] = gridToWorld(scenario, gx, gy);
  return { x, z };
}

export function interpolatedUnitPosition(
  scenario: Scenario,
  previous: WorldState | null,
  latest: WorldState,
  unit: UnitState,
  alpha: number,
): { x: number; z: number } {
  const current = unitPositionAt(scenario, latest, unit);
  if (previous === null) return current;
  const previousUnit = previous.units.find((candidate) => candidate.id === unit.id);
  if (previousUnit === undefined) return current;
  const before = unitPositionAt(scenario, previous, previousUnit);
  const t = Math.min(1, Math.max(0, alpha));
  return {
    x: before.x + (current.x - before.x) * t,
    z: before.z + (current.z - before.z) * t,
  };
}
