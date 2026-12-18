import type { Item, Scenario, UnitState, WorldState } from '../contracts';

const ITEM_COLORS: Record<Item, string> = {
  iron_ore: '#94a3b8',
  copper_ore: '#f59e0b',
  plate: '#cbd5e1',
  wire: '#fb923c',
  gear: '#60a5fa',
  module: '#a78bfa',
};

const ITEM_NAMES: Record<Item, string> = {
  iron_ore: 'Iron ore',
  copper_ore: 'Copper ore',
  plate: 'Plate',
  wire: 'Wire',
  gear: 'Gear',
  module: 'Module',
};

const MACHINE_NAMES: Record<string, string> = {
  mine_iron: 'Iron mine',
  smelter: 'Smelter',
  mine_copper: 'Copper mine',
  refinery: 'Refinery',
  mill: 'Parts mill',
  assembly: 'Assembly',
  dock: 'Export dock',
  mine_backup: 'Backup mine',
};

const CROSSING_NAMES: Record<string, string> = {
  bridge_central: 'Central bridge',
  bridge_south: 'South bridge',
};

const MACHINE_KIND_COLORS: Record<string, string> = {
  mine: '#7c5c3e',
  smelter: '#8a4b3c',
  refinery: '#4b6a8a',
  mill: '#5d6b4a',
  assembly: '#6b5b95',
  dock: '#3f6f6f',
};

const STATUS_COLORS: Record<string, string> = {
  running: '#22c55e',
  starved: '#f59e0b',
  blocked: '#ef4444',
  unpowered: '#1f2937',
  disabled: '#334155',
};

export const SCENE_PITCH_DEGREES = 55;
export const SCENE_MARGIN = 0.05;
export const SCENE_CAMERA_DISTANCE = 45;

export const ITEM_ORDER: Item[] = [
  'iron_ore',
  'copper_ore',
  'plate',
  'wire',
  'gear',
  'module',
];

export function itemColor(item: string): string {
  return ITEM_COLORS[item as Item] ?? '#f472b6';
}

export function itemLabel(item: string): string {
  return ITEM_NAMES[item as Item] ?? item;
}

export function cargoColor(item: string | null): string {
  if (item === null) return '#e2e8f0';
  return itemColor(item);
}

export function machineStatusColor(status: string): string {
  return STATUS_COLORS[status] ?? '#475569';
}

export function machineKindColor(kind: string): string {
  return MACHINE_KIND_COLORS[kind] ?? '#64748b';
}

export function machineDisplayName(id: string): string {
  return MACHINE_NAMES[id] ?? id;
}

export function crossingDisplayName(id: string): string {
  return CROSSING_NAMES[id] ?? id;
}

export function entityDisplayName(kind: 'crossing' | 'machine', id: string): string {
  return kind === 'crossing' ? crossingDisplayName(id) : machineDisplayName(id);
}

export const MACHINE_LABEL_OFFSETS: Record<string, [number, number]> = {
  mine_iron: [-1.3, -0.8],
  smelter: [0, -1.1],
  mine_copper: [-1.3, 0.8],
  refinery: [-1.4, -0.8],
  mill: [-1.4, -0.8],
  assembly: [-1.6, -1.0],
  dock: [1.5, -1.0],
  mine_backup: [1.3, -0.8],
};

export const BRIDGE_LABEL_OFFSET: [number, number] = [0, -1.5];

export function machineLabelPosition(
  scenario: Scenario,
  machineId: string,
): [number, number] | null {
  const machine = scenario.machines.find((candidate) => candidate.id === machineId);
  if (machine === undefined) return null;
  const node = scenario.nodes.find((candidate) => candidate.id === machine.node);
  if (node === undefined) return null;
  const [x, z] = gridToWorld(scenario, node.x, node.y);
  const offset = MACHINE_LABEL_OFFSETS[machineId] ?? [0, -1.0];
  return [x + offset[0], z + offset[1]];
}

export function bridgeLabelPosition(
  scenario: Scenario,
  crossingId: string,
): [number, number] | null {
  const crossing = scenario.crossings.find((candidate) => candidate.id === crossingId);
  const edgeId = crossing?.edges[0];
  if (edgeId === undefined) return null;
  const edge = scenario.edges.find((candidate) => candidate.id === edgeId);
  if (edge === undefined) return null;
  const from = scenario.nodes.find((candidate) => candidate.id === edge.from);
  const to = scenario.nodes.find((candidate) => candidate.id === edge.to);
  if (from === undefined || to === undefined) return null;
  const [ax, az] = gridToWorld(scenario, from.x, from.y);
  const [bx, bz] = gridToWorld(scenario, to.x, to.y);
  return [(ax + bx) / 2 + BRIDGE_LABEL_OFFSET[0], (az + bz) / 2 + BRIDGE_LABEL_OFFSET[1]];
}

export function machineStatusWord(status: string): string | null {
  return status === 'running' ? null : status;
}

export function gridToWorld(scenario: Scenario, x: number, y: number): [number, number] {
  void scenario;
  return [x, y];
}

export function sceneCameraPosition(
  targetX = 16,
  targetZ = 12,
  pitchDegrees = SCENE_PITCH_DEGREES,
  distance = SCENE_CAMERA_DISTANCE,
): [number, number, number] {
  const pitch = (pitchDegrees * Math.PI) / 180;
  const horizontal = distance * Math.cos(pitch);
  const height = distance * Math.sin(pitch);
  return [targetX, height, targetZ + horizontal];
}

export function sceneCameraZoom(
  canvasWidth: number,
  canvasHeight: number,
  mapWidth = 32,
  mapHeight = 24,
  pitchDegrees = SCENE_PITCH_DEGREES,
  margin = SCENE_MARGIN,
): number {
  const pitch = (pitchDegrees * Math.PI) / 180;
  const projectedHeight = mapHeight * Math.sin(pitch);
  const usable = 1 - margin * 2;
  const fitWidth = (canvasWidth * usable) / Math.max(1, mapWidth);
  const fitHeight = (canvasHeight * usable) / Math.max(1, projectedHeight);
  return Math.max(0.001, Math.min(fitWidth, fitHeight));
}

function nodePosition(scenario: Scenario, nodeId: string): { x: number; z: number } | null {
  const node = scenario.nodes.find((candidate) => candidate.id === nodeId);
  if (node === undefined) return null;
  const [x, z] = gridToWorld(scenario, node.x, node.y);
  return { x, z };
}

function queueOffset(
  scenario: Scenario,
  state: WorldState,
  unit: UnitState,
  nodeId: string,
): { x: number; z: number } {
  const base = nodePosition(scenario, nodeId);
  if (base === null) return { x: 0, z: 0 };
  const atNode = state.units.filter(
    (candidate) => candidate.at.kind === 'node' && candidate.at.node === nodeId,
  );
  let rank = 0;
  for (let i = 0; i < atNode.length; i++) {
    if (atNode[i]!.id === unit.id) {
      rank = i;
      break;
    }
  }
  if (rank === 0 && unit.wait <= 0) return base;
  let incoming: Scenario['edges'][number] | undefined;
  for (let i = 0; i < scenario.edges.length; i++) {
    const edge = scenario.edges[i]!;
    if (edge.to === nodeId) {
      incoming = edge;
      break;
    }
  }
  if (incoming === undefined) return base;
  const previous = nodePosition(scenario, incoming.from);
  if (previous === null) return base;
  const dx = previous.x - base.x;
  const dz = previous.z - base.z;
  const length = Math.hypot(dx, dz) || 1;
  const distance = 0.35 + rank * 0.7;
  return {
    x: base.x + (dx / length) * distance,
    z: base.z + (dz / length) * distance,
  };
}

export function unitPositionAt(
  scenario: Scenario,
  state: WorldState,
  unit: UnitState,
): { x: number; z: number } {
  const at = unit.at;
  if (at.kind === 'node') {
    return queueOffset(scenario, state, unit, at.node);
  }
  const edge = scenario.edges.find((candidate) => candidate.id === at.edge);
  if (edge === undefined) return { x: 0, z: 0 };
  const from = nodePosition(scenario, edge.from);
  const to = nodePosition(scenario, edge.to);
  if (from === null || to === null) return { x: 0, z: 0 };
  const ratio = Math.min(1, Math.max(0, at.t / Math.max(1, at.tEnd)));
  return {
    x: from.x + (to.x - from.x) * ratio,
    z: from.z + (to.z - from.z) * ratio,
  };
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

export function unitHeading(
  scenario: Scenario,
  state: WorldState,
  unit: UnitState,
): number {
  const at = unit.at;
  if (at.kind === 'edge') {
    const edge = scenario.edges.find((candidate) => candidate.id === at.edge);
    if (edge !== undefined) {
      const from = nodePosition(scenario, edge.from);
      const to = nodePosition(scenario, edge.to);
      if (from !== null && to !== null) return Math.atan2(to.x - from.x, to.z - from.z);
    }
  } else if (unit.job !== null && unit.job.path.length > 0) {
    const edge = scenario.edges.find((candidate) => candidate.id === unit.job!.path[0]);
    if (edge !== undefined) {
      const from = nodePosition(scenario, edge.from);
      const to = nodePosition(scenario, edge.to);
      if (from !== null && to !== null) return Math.atan2(to.x - from.x, to.z - from.z);
    }
  }
  void state;
  return 0;
}
