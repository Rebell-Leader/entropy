import { describe, expect, it } from 'vitest';
import { tinyScenario } from '../src/scenarios/tiny';

const nodeIds = () => new Set(tinyScenario.nodes.map((n) => n.id));
const machineIds = () => new Set(tinyScenario.machines.map((m) => m.id));

describe('tiny scenario shape (WP1 step 3)', () => {
  it('has one mine, one smelter, one dock-like sink, four nodes, one crossing, two haulers', () => {
    expect(tinyScenario.machines.map((m) => m.kind)).toEqual(['mine', 'smelter', 'dock']);
    expect(tinyScenario.nodes).toHaveLength(4);
    expect(tinyScenario.crossings).toHaveLength(1);
    expect(tinyScenario.fleet.haulers).toBe(2);
    expect(tinyScenario.belts).toHaveLength(1);
    expect(tinyScenario.lanes).toHaveLength(1);
  });

  it('references only existing nodes, machines and edges', () => {
    const nodes = nodeIds();
    const machines = machineIds();
    const edges = new Set(tinyScenario.edges.map((e) => e.id));

    for (const edge of tinyScenario.edges) {
      expect(edges.has(edge.id)).toBe(true);
      expect(nodes.has(edge.from)).toBe(true);
      expect(nodes.has(edge.to)).toBe(true);
      expect(edge.lengthTicks).toBeGreaterThan(0);
      expect(edge.capacity).toBeGreaterThan(0);
    }
    for (const machine of tinyScenario.machines) {
      expect(nodes.has(machine.node)).toBe(true);
    }
    for (const belt of tinyScenario.belts) {
      expect(machines.has(belt.from)).toBe(true);
      expect(machines.has(belt.to)).toBe(true);
      expect(belt.intervalTicks).toBeGreaterThan(0);
    }
    for (const lane of tinyScenario.lanes) {
      expect(machines.has(lane.from)).toBe(true);
      expect(machines.has(lane.to)).toBe(true);
    }
    for (const crossing of tinyScenario.crossings) {
      for (const edge of crossing.edges) expect(edges.has(edge)).toBe(true);
    }
    expect(nodes.has(tinyScenario.fleet.startNode)).toBe(true);
  });

  it('has unique ids for nodes, machines, edges and lanes', () => {
    const unique = (ids: string[]) => new Set(ids).size === ids.length;
    expect(unique(tinyScenario.nodes.map((n) => n.id))).toBe(true);
    expect(unique(tinyScenario.machines.map((m) => m.id))).toBe(true);
    expect(unique(tinyScenario.edges.map((e) => e.id))).toBe(true);
    expect(unique(tinyScenario.lanes.map((l) => l.id))).toBe(true);
    expect(unique(tinyScenario.crossings.map((c) => c.id))).toBe(true);
  });

  it('makes every road link bidirectional', () => {
    const pairs = new Set(tinyScenario.edges.map((e) => `${e.from}>${e.to}`));
    for (const edge of tinyScenario.edges) {
      expect(pairs.has(`${edge.to}>${edge.from}`)).toBe(true);
    }
  });

  it('pairs the two bridge directions in the crossing', () => {
    const crossing = tinyScenario.crossings[0]!;
    expect(crossing.edges).toHaveLength(2);
    const [a, b] = crossing.edges.map((id) => tinyScenario.edges.find((e) => e.id === id)!);
    if (!a || !b) throw new Error('crossing edge missing');
    expect(a.from).toBe(b.to);
    expect(a.to).toBe(b.from);
  });

  it('moves the lane item from a machine that produces it to one that consumes it', () => {
    const lane = tinyScenario.lanes[0]!;
    const from = tinyScenario.machines.find((m) => m.id === lane.from)!;
    const to = tinyScenario.machines.find((m) => m.id === lane.to)!;
    expect(from.outputs.some((o) => o.item === lane.item)).toBe(true);
    expect(to.inputs.some((i) => i.item === lane.item)).toBe(true);
  });
});
