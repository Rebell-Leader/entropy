import type { Decide, EdgeDef, Physics, Scenario, WorldState } from '../contracts';
import { createWorld, tick } from '../sim';

/**
 * Split River Works (docs/04 §2 starter data, tuned in WP2). Coordinates are
 * the walkable service ports; edge travel time is Manhattan cells × 2.
 */
const machineNodes: { id: string; x: number; y: number }[] = [
  { id: 'mine_iron', x: 3, y: 5 },
  { id: 'smelter', x: 9, y: 5 },
  { id: 'mine_copper', x: 4, y: 17 },
  { id: 'refinery', x: 20, y: 6 },
  { id: 'mill', x: 22, y: 14 },
  { id: 'assembly', x: 26, y: 10 },
  { id: 'dock', x: 29, y: 10 },
  { id: 'mine_backup', x: 28, y: 19 },
];

const junctionNodes: { id: string; x: number; y: number }[] = [
  { id: 'w_hub', x: 12, y: 10 },
  { id: 'cw', x: 14, y: 10 },
  { id: 'ce', x: 17, y: 10 },
  { id: 'sw', x: 14, y: 21 },
  { id: 'se', x: 17, y: 21 },
  { id: 'e_hub', x: 20, y: 10 },
];

const nodes = [...machineNodes, ...junctionNodes];

function nodeCoord(id: string): { x: number; y: number } {
  const node = nodes.find((n) => n.id === id);
  if (!node) throw new Error(`split-river: unknown node ${id}`);
  return node;
}

function edgeId(from: string, to: string): string {
  return `e_${from}_${to}`;
}

/** Final tuned edge capacity (WP2 step 5). */
const EDGE_CAPACITY = 4;
/** Final tuned bridge capacities (WP2 step 5). */
const CENTRAL_BRIDGE_CAPACITY = 3;
const SOUTH_BRIDGE_CAPACITY = 1;
/** Final tuned bridge length in ticks (WP2 step 5). */
const BRIDGE_LENGTH_TICKS = 54;
/** Final tuned port service time (WP2 step 5). */
const SERVICE_TICKS = 7;

const undirectedLinks: [string, string][] = [
  ['mine_copper', 'w_hub'],
  ['mine_copper', 'sw'],
  ['smelter', 'w_hub'],
  ['w_hub', 'cw'],
  ['w_hub', 'sw'],
  ['cw', 'ce'],
  ['sw', 'se'],
  ['ce', 'e_hub'],
  ['e_hub', 'refinery'],
  ['e_hub', 'mill'],
  ['e_hub', 'assembly'],
  ['se', 'mill'],
  ['se', 'mine_backup'],
  ['mine_backup', 'mill'],
  ['refinery', 'assembly'],
  ['mill', 'assembly'],
  ['assembly', 'dock'],
];

const bridgePairs: { pair: [string, string]; capacity: number }[] = [
  { pair: ['cw', 'ce'], capacity: CENTRAL_BRIDGE_CAPACITY },
  { pair: ['sw', 'se'], capacity: SOUTH_BRIDGE_CAPACITY },
];

function bridgeConfig(from: string, to: string): { capacity: number; lengthTicks: number } | null {
  for (let i = 0; i < bridgePairs.length; i++) {
    const entry = bridgePairs[i]!;
    const [a, b] = entry.pair;
    if ((a === from && b === to) || (a === to && b === from)) {
      return { capacity: entry.capacity, lengthTicks: BRIDGE_LENGTH_TICKS };
    }
  }
  return null;
}

function makeEdge(from: string, to: string, capacity: number, lengthTicks?: number): EdgeDef {
  const a = nodeCoord(from);
  const b = nodeCoord(to);
  return {
    id: edgeId(from, to),
    from,
    to,
    lengthTicks: lengthTicks ?? (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * 2,
    capacity,
  };
}

function makeEdges(): EdgeDef[] {
  const edges: EdgeDef[] = [];
  for (const [a, b] of undirectedLinks) {
    const forward = bridgeConfig(a, b);
    const backward = bridgeConfig(b, a);
    edges.push(
      makeEdge(
        a,
        b,
        forward?.capacity ?? EDGE_CAPACITY,
        forward?.lengthTicks,
      ),
    );
    edges.push(
      makeEdge(
        b,
        a,
        backward?.capacity ?? EDGE_CAPACITY,
        backward?.lengthTicks,
      ),
    );
  }
  return edges;
}

export const splitRiverScenario: Scenario = {
  id: 'split-river',
  version: 1,
  grid: { w: 32, h: 24 },
  nodes,
  edges: makeEdges(),
  crossings: [
    {
      id: 'bridge_central',
      edges: [edgeId('cw', 'ce'), edgeId('ce', 'cw')],
    },
    {
      id: 'bridge_south',
      edges: [edgeId('sw', 'se'), edgeId('se', 'sw')],
    },
  ],
  machines: [
    {
      id: 'mine_iron',
      kind: 'mine',
      node: 'mine_iron',
      inputs: [],
      outputs: [{ item: 'iron_ore', qty: 2 }],
      cycleTicks: 40,
      draw: 2,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: true,
    },
    {
      id: 'smelter',
      kind: 'smelter',
      node: 'smelter',
      inputs: [{ item: 'iron_ore', qty: 2 }],
      outputs: [{ item: 'plate', qty: 2 }],
      cycleTicks: 40,
      draw: 3,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: true,
    },
    {
      id: 'mine_copper',
      kind: 'mine',
      node: 'mine_copper',
      inputs: [],
      outputs: [{ item: 'copper_ore', qty: 2 }],
      cycleTicks: 40,
      draw: 2,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: true,
    },
    {
      id: 'refinery',
      kind: 'refinery',
      node: 'refinery',
      inputs: [{ item: 'copper_ore', qty: 2 }],
      outputs: [{ item: 'wire', qty: 2 }],
      cycleTicks: 40,
      draw: 3,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: true,
    },
    {
      id: 'mill',
      kind: 'mill',
      node: 'mill',
      inputs: [{ item: 'plate', qty: 2 }],
      outputs: [{ item: 'gear', qty: 1 }],
      cycleTicks: 40,
      draw: 2,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: true,
    },
    {
      id: 'assembly',
      kind: 'assembly',
      node: 'assembly',
      inputs: [
        { item: 'gear', qty: 1 },
        { item: 'wire', qty: 2 },
      ],
      outputs: [{ item: 'module', qty: 1 }],
      cycleTicks: 40,
      draw: 4,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: true,
    },
    {
      id: 'dock',
      kind: 'dock',
      node: 'dock',
      inputs: [{ item: 'module', qty: 1 }],
      outputs: [],
      cycleTicks: 0,
      draw: 0,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: true,
    },
    {
      id: 'mine_backup',
      kind: 'mine',
      node: 'mine_backup',
      inputs: [],
      outputs: [{ item: 'copper_ore', qty: 2 }],
      cycleTicks: 80,
      draw: 5,
      bufferCap: 12,
      serviceTicks: SERVICE_TICKS,
      startsEnabled: false,
    },
  ],
  belts: [{ from: 'mine_iron', to: 'smelter', item: 'iron_ore', intervalTicks: 20 }],
  lanes: [
    { id: 'cu', item: 'copper_ore', from: 'mine_copper', to: 'refinery' },
    { id: 'pl', item: 'plate', from: 'smelter', to: 'mill' },
    { id: 'wi', item: 'wire', from: 'refinery', to: 'assembly' },
    { id: 'ge', item: 'gear', from: 'mill', to: 'assembly' },
    { id: 'mo', item: 'module', from: 'assembly', to: 'dock' },
    { id: 'bk', item: 'copper_ore', from: 'mine_backup', to: 'refinery' },
  ],
  fleet: { haulers: 12, startNode: 'e_hub', cargoCap: 4 },
  power: { firm: 12, solar: 10, batteryCap: 2400 },
  day: { lengthTicks: 1200, lightTicks: 800 },
  limits: { maxRules: 6, maxConds: 3, cooldownTicks: 200 },
};

export const SPLIT_RIVER_WARM_START_TICKS = 2400;

/**
 * Warm-start builder: run 2,400 ticks under default settings and return that
 * state (WP2 step 1). The default decision returns an empty partial, which
 * normalizes to the scenario's default settings.
 */
export function buildSplitRiverWarmStart(
  seed = 1,
  ticks = SPLIT_RIVER_WARM_START_TICKS,
): WorldState {
  const state = createWorld(splitRiverScenario, seed);
  const physics: Physics = { aetherite: null };
  const decide: Decide = () => ({});
  for (let t = 0; t < ticks; t++) {
    tick(splitRiverScenario, state, physics, decide);
  }
  return state;
}
