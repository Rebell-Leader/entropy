import type { Scenario, WorldState } from '../contracts';

export interface Route {
  path: string[];
  cost: number;
}

const INF = 2_000_000_000;

/**
 * Dijkstra over open edges (docs/04 §6). Cost is `lengthTicks`, plus
 * `edgeLoad * 10` when routing is `least_congested`, plus 1,000 for edges of
 * crossings in `avoid`. Closed crossings are excluded.
 */
export function findRoute(
  scenario: Scenario,
  state: WorldState,
  fromNode: string,
  toNode: string,
): Route | null {
  const fromIdx = findNodeIndex(scenario, fromNode);
  const toIdx = findNodeIndex(scenario, toNode);
  if (fromIdx < 0 || toIdx < 0) return null;
  if (fromIdx === toIdx) return { path: [], cost: 0 };

  const n = scenario.nodes.length;
  const dist: number[] = [];
  const prevNode: number[] = [];
  const prevEdge: number[] = [];
  const visited: boolean[] = [];
  for (let i = 0; i < n; i++) {
    dist.push(INF);
    prevNode.push(-1);
    prevEdge.push(-1);
    visited.push(false);
  }
  dist[fromIdx] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    for (let i = 0; i < n; i++) {
      if (visited[i]) continue;
      const d = dist[i]!;
      if (d >= INF) continue;
      if (u < 0 || d < dist[u]! || (d === dist[u]! && i < u)) u = i;
    }
    if (u < 0) break;
    if (u === toIdx) break;
    visited[u] = true;
    const nodeId = scenario.nodes[u]!.id;

    for (let e = 0; e < scenario.edges.length; e++) {
      const edge = scenario.edges[e]!;
      if (edge.from !== nodeId) continue;
      const v = findNodeIndex(scenario, edge.to);
      if (v < 0 || visited[v]) continue;
      if (!isEdgeOpen(scenario, state, edge.id)) continue;

      let cost = edge.lengthTicks;
      if (state.settings.routing === 'least_congested') {
        cost += (state.edgeLoad[e] ?? 0) * 10;
      }
      if (isEdgeAvoided(scenario, state, edge.id)) cost += 1000;

      const candidate = dist[u]! + cost;
      if (candidate < dist[v]!) {
        dist[v] = candidate;
        prevNode[v] = u;
        prevEdge[v] = e;
      }
    }
  }

  if (dist[toIdx]! >= INF) return null;

  const path: string[] = [];
  let current = toIdx;
  while (current !== fromIdx) {
    const e = prevEdge[current]!;
    if (e < 0) return null;
    path.push(scenario.edges[e]!.id);
    current = prevNode[current]!;
    if (current < 0) return null;
  }
  path.reverse();
  return { path, cost: dist[toIdx]! };
}

/** True when the edge is not part of a closed crossing. */
export function isEdgeOpen(scenario: Scenario, state: WorldState, edgeId: string): boolean {
  for (let c = 0; c < scenario.crossings.length; c++) {
    const crossing = scenario.crossings[c]!;
    if (!containsEdge(crossing.edges, edgeId)) continue;
    if (state.crossingOpen[c] === false) return false;
  }
  return true;
}

function isEdgeAvoided(scenario: Scenario, state: WorldState, edgeId: string): boolean {
  for (let c = 0; c < scenario.crossings.length; c++) {
    const crossing = scenario.crossings[c]!;
    if (!containsEdge(crossing.edges, edgeId)) continue;
    for (let a = 0; a < state.settings.avoid.length; a++) {
      if (state.settings.avoid[a] === crossing.id) return true;
    }
  }
  return false;
}

function containsEdge(edges: string[], edgeId: string): boolean {
  for (let i = 0; i < edges.length; i++) {
    if (edges[i] === edgeId) return true;
  }
  return false;
}

function findNodeIndex(scenario: Scenario, id: string): number {
  for (let i = 0; i < scenario.nodes.length; i++) {
    if (scenario.nodes[i]!.id === id) return i;
  }
  return -1;
}
