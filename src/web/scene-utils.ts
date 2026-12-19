import type { Item, Scenario, UnitState, WorldState } from '../contracts';

const ITEM_COLORS: Record<Item, string> = {
  iron_ore: '#fb923c',
  copper_ore: '#f97316',
  plate: '#e6edf5',
  wire: '#fdba74',
  gear: '#8d9aac',
  module: '#22d3ee',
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
  mine: '#5b4634',
  smelter: '#6b3b2a',
  refinery: '#2f5a6b',
  mill: '#4c5664',
  assembly: '#414d63',
  dock: '#2f5f63',
};

const STATUS_COLORS: Record<string, string> = {
  running: '#22c55e',
  starved: '#f59e0b',
  blocked: '#ef4444',
  unpowered: '#1f2937',
  disabled: '#334155',
};

export const SCENE_PITCH_DEGREES = 50;
export const SCENE_MARGIN = 0.03;
export const SCENE_CAMERA_DISTANCE = 45;
export const MACHINE_HEIGHT_SCALE = 1.6;
export const TALL_PART_HEIGHT_SCALE = 2;
export const SCENE_LIGHT_POSITION: [number, number, number] = [2, 32, 42];
export const SCENE_LIGHT_TARGET: [number, number, number] = [16, 0, 12];
export const SCENE_SHADOW_MAP_SIZE = 1024;
export const SCENE_SHADOW_EXTENT = 22;
export const RIVER_START_X = 15;
export const RIVER_END_X = 16;
export const RIVER_CENTER_X = (RIVER_START_X + RIVER_END_X) / 2;
export const RIVER_WIDTH = RIVER_END_X - RIVER_START_X;
export const BANK_HEIGHT = 0.4;
export const ROAD_DASH_SPACING = 1;
export const ROAD_DASH_LENGTH = 0.45;
export const BELT_LUMP_COUNT = 3;
export const POWER_SCENERY_X = 24;
export const POWER_SCENERY_Z = 20;
export const BATTERY_BAR_COUNT = 8;
export const NIGHT_DIM_FACTOR = 0.55;
export const DOCK_DROP_DURATION_SECONDS = 3;
export const DOCK_DROP_SHRINK_START_SECONDS = 2;
export const DOCK_DROP_TARGET_Y = 1.62;

export function beltLumpPhase(
  tick: number,
  intervalTicks: number,
  index: number,
  count = BELT_LUMP_COUNT,
): number {
  const safeInterval = Math.max(1, intervalTicks);
  const safeCount = Math.max(1, count);
  const period = safeInterval * safeCount;
  const raw = tick / period + index / safeCount;
  return ((raw % 1) + 1) % 1;
}

export function batteryLitBars(percent: number, count = BATTERY_BAR_COUNT): number {
  const clamped = Math.min(100, Math.max(0, percent));
  if (clamped <= 0) return 0;
  return Math.min(count, Math.max(1, Math.ceil((clamped / 100) * count)));
}

export function nightDimmedIntensity(dayIntensity: number, isDay: boolean): number {
  return isDay ? dayIntensity : dayIntensity * NIGHT_DIM_FACTOR;
}

export interface DockDropState {
  y: number;
  scale: number;
  visible: boolean;
}

export function dockDropState(elapsedSeconds: number): DockDropState {
  if (elapsedSeconds >= DOCK_DROP_DURATION_SECONDS) {
    return { y: DOCK_DROP_TARGET_Y, scale: 0, visible: false };
  }
  const dropProgress = Math.min(1, Math.max(0, elapsedSeconds / 0.35));
  const y = 2.8 - (2.8 - DOCK_DROP_TARGET_Y) * (dropProgress * dropProgress);
  let scale = 1;
  if (elapsedSeconds > DOCK_DROP_SHRINK_START_SECONDS) {
    const shrink =
      (elapsedSeconds - DOCK_DROP_SHRINK_START_SECONDS) /
      (DOCK_DROP_DURATION_SECONDS - DOCK_DROP_SHRINK_START_SECONDS);
    scale = Math.max(0, 1 - shrink);
  }
  return { y, scale, visible: true };
}

export interface BankSpec {
  id: 'west' | 'east';
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
}

export function bankSpecs(scenario: Scenario): BankSpec[] {
  const depth = scenario.grid.h;
  const westWidth = RIVER_START_X;
  const eastWidth = scenario.grid.w - RIVER_END_X;
  return [
    { id: 'west', x: westWidth / 2, z: depth / 2, width: westWidth, depth, height: BANK_HEIGHT },
    {
      id: 'east',
      x: RIVER_END_X + eastWidth / 2,
      z: depth / 2,
      width: eastWidth,
      depth,
      height: BANK_HEIGHT,
    },
  ];
}

export interface JunctionSpec {
  id: string;
  x: number;
  z: number;
}

export function junctionSpecs(scenario: Scenario): JunctionSpec[] {
  const machineNodes = new Set<string>();
  for (let i = 0; i < scenario.machines.length; i++) {
    machineNodes.add(scenario.machines[i]!.node);
  }
  const out: JunctionSpec[] = [];
  for (let i = 0; i < scenario.nodes.length; i++) {
    const node = scenario.nodes[i]!;
    if (machineNodes.has(node.id)) continue;
    const [x, z] = gridToWorld(scenario, node.x, node.y);
    out.push({ id: node.id, x, z });
  }
  return out;
}

export function roadDashOffsets(length: number): number[] {
  const offsets: number[] = [];
  if (length < 1) return offsets;
  const first = -length / 2 + 0.5;
  const last = length / 2 - 0.25;
  for (let x = first; x <= last; x += ROAD_DASH_SPACING) offsets.push(Number(x.toFixed(3)));
  return offsets;
}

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

const MACHINE_ACCENT_COLORS: Record<string, string> = {
  mine: '#f59e0b',
  smelter: '#f97316',
  refinery: '#06b6d4',
  mill: '#eab308',
  assembly: '#8b5cf6',
  dock: '#0ea5e9',
};

export function machineAccentColor(kind: string): string {
  return MACHINE_ACCENT_COLORS[kind] ?? '#f97316';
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
  mine_iron: [0, -1.5],
  smelter: [0, 1.5],
  mine_copper: [0, 1.5],
  refinery: [0, -1.5],
  mill: [0, 1.6],
  assembly: [0, 1.6],
  dock: [1.2, -1.5],
  mine_backup: [-1.5, -1.0],
};

export const MACHINE_LABEL_Y = 2.05;
export const BRIDGE_LABEL_OFFSET: [number, number] = [0, -1.5];
const SCENE_TARGET_X = 16;
const SCENE_TARGET_Z = 12;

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
  targetX = SCENE_TARGET_X,
  targetZ = SCENE_TARGET_Z,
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

export function projectWorldToCanvasAtZoom(
  x: number,
  y: number,
  z: number,
  canvasWidth: number,
  canvasHeight: number,
  zoom: number,
): { x: number; y: number } {
  const pitch = (SCENE_PITCH_DEGREES * Math.PI) / 180;
  const sin = Math.sin(pitch);
  const cos = Math.cos(pitch);
  const right = x - SCENE_TARGET_X;
  const up = y * cos - (z - SCENE_TARGET_Z) * sin;
  return {
    x: canvasWidth / 2 + right * zoom,
    y: canvasHeight / 2 - up * zoom,
  };
}

export function projectWorldToCanvas(
  x: number,
  y: number,
  z: number,
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } {
  return projectWorldToCanvasAtZoom(
    x,
    y,
    z,
    canvasWidth,
    canvasHeight,
    sceneCameraZoom(canvasWidth, canvasHeight),
  );
}

export interface LabelRect {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export function labelRectSize(
  name: string,
  statusWord: string | null,
): { width: number; height: number } {
  const nameWidth = name.length * 6.2;
  const statusWidth = statusWord === null ? 0 : 4 + statusWord.length * 5.4;
  const width = 8 + 2 + 6 + 4 + nameWidth + statusWidth;
  const height = 2 + 2 + Math.ceil(11 * 1.15);
  return { width, height };
}

export function machineLabelRect(
  scenario: Scenario,
  machineId: string,
  canvasWidth: number,
  canvasHeight: number,
  statusWord: string | null = null,
  zoom?: number,
): LabelRect | null {
  const position = machineLabelPosition(scenario, machineId);
  if (position === null) return null;
  const center =
    zoom === undefined
      ? projectWorldToCanvas(
          position[0],
          MACHINE_LABEL_Y,
          position[1],
          canvasWidth,
          canvasHeight,
        )
      : projectWorldToCanvasAtZoom(
          position[0],
          MACHINE_LABEL_Y,
          position[1],
          canvasWidth,
          canvasHeight,
          zoom,
        );
  const size = labelRectSize(machineDisplayName(machineId), statusWord);
  return {
    id: machineId,
    left: center.x - size.width / 2,
    top: center.y - size.height / 2,
    right: center.x + size.width / 2,
    bottom: center.y + size.height / 2,
    width: size.width,
    height: size.height,
    centerX: center.x,
    centerY: center.y,
  };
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

export function localToWorldXZ(
  x: number,
  z: number,
  heading: number,
  localX: number,
  localZ: number,
): { x: number; z: number } {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  return {
    x: x + localX * cos + localZ * sin,
    z: z - localX * sin + localZ * cos,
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
