import { describe, expect, it } from 'vitest';
import type { Scenario } from '../src/contracts';
import { splitRiverScenario, buildSplitRiverWarmStart } from '../src/scenarios/split-river';
import { hash } from '../src/sim';

const nodeIds = () => new Set(splitRiverScenario.nodes.map((n) => n.id));
const machineIds = () => new Set(splitRiverScenario.machines.map((m) => m.id));
const edgeById = (id: string) => splitRiverScenario.edges.find((e) => e.id === id);

function edgeBetween(scenario: Scenario, from: string, to: string) {
  const edge = scenario.edges.find((e) => e.from === from && e.to === to);
  if (!edge) throw new Error(`missing edge ${from} -> ${to}`);
  return edge;
}

function manhattan(scenario: Scenario, a: string, b: string): number {
  const na = scenario.nodes.find((n) => n.id === a);
  const nb = scenario.nodes.find((n) => n.id === b);
  if (!na || !nb) throw new Error(`missing node ${a} or ${b}`);
  return Math.abs(na.x - nb.x) + Math.abs(na.y - nb.y);
}

describe('Split River Works starter scenario (WP2 step 1)', () => {
  it('has the starter identity, grid, power, day and limits', () => {
    expect(splitRiverScenario.id).toBe('split-river');
    expect(splitRiverScenario.version).toBe(1);
    expect(splitRiverScenario.grid).toEqual({ w: 32, h: 24 });
    expect(splitRiverScenario.power).toEqual({ firm: 12, solar: 10, batteryCap: 2400 });
    expect(splitRiverScenario.day).toEqual({ lengthTicks: 1200, lightTicks: 800 });
    expect(splitRiverScenario.fleet).toEqual({ haulers: 12, startNode: 'e_hub', cargoCap: 4 });
    expect(splitRiverScenario.limits.maxRules).toBe(6);
    expect(splitRiverScenario.limits.maxConds).toBe(3);
  });

  it('places the eight machines at the starter coordinates with the starter recipes', () => {
    const expected = [
      { id: 'mine_iron', kind: 'mine', x: 3, y: 5, cycle: 40, draw: 2, inputs: [], outputs: [{ item: 'iron_ore', qty: 2 }] },
      { id: 'smelter', kind: 'smelter', x: 9, y: 5, cycle: 40, draw: 3, inputs: [{ item: 'iron_ore', qty: 2 }], outputs: [{ item: 'plate', qty: 2 }] },
      { id: 'mine_copper', kind: 'mine', x: 4, y: 17, cycle: 40, draw: 2, inputs: [], outputs: [{ item: 'copper_ore', qty: 2 }] },
      { id: 'refinery', kind: 'refinery', x: 20, y: 6, cycle: 40, draw: 3, inputs: [{ item: 'copper_ore', qty: 2 }], outputs: [{ item: 'wire', qty: 2 }] },
      { id: 'mill', kind: 'mill', x: 22, y: 14, cycle: 40, draw: 2, inputs: [{ item: 'plate', qty: 2 }], outputs: [{ item: 'gear', qty: 1 }] },
      { id: 'assembly', kind: 'assembly', x: 26, y: 10, cycle: 40, draw: 4, inputs: [{ item: 'gear', qty: 1 }, { item: 'wire', qty: 2 }], outputs: [{ item: 'module', qty: 1 }] },
      { id: 'dock', kind: 'dock', x: 29, y: 10, cycle: 0, draw: 0, inputs: [{ item: 'module', qty: 1 }], outputs: [] },
      { id: 'mine_backup', kind: 'mine', x: 28, y: 19, cycle: 80, draw: 5, inputs: [], outputs: [{ item: 'copper_ore', qty: 2 }] },
    ] as const;

    expect(splitRiverScenario.machines.map((m) => m.id)).toEqual(expected.map((m) => m.id));
    for (let i = 0; i < expected.length; i++) {
      const exp = expected[i]!;
      const def = splitRiverScenario.machines[i]!;
      const node = splitRiverScenario.nodes.find((n) => n.id === def.node)!;
      expect(node).toBeDefined();
      expect([node.x, node.y]).toEqual([exp.x, exp.y]);
      expect(def.kind).toBe(exp.kind);
      expect(def.cycleTicks).toBe(exp.cycle);
      expect(def.draw).toBe(exp.draw);
      expect(def.inputs).toEqual(exp.inputs);
      expect(def.outputs).toEqual(exp.outputs);
      expect(def.bufferCap).toBe(12);
      expect(def.serviceTicks).toBe(7);
      expect(def.startsEnabled).toBe(exp.id !== 'mine_backup');
    }
  });

  it('has the six junction nodes and 17 bidirectional links with Manhattan×2 lengths', () => {
    const junctions: [string, number, number][] = [
      ['w_hub', 12, 10],
      ['cw', 14, 10],
      ['ce', 17, 10],
      ['sw', 14, 21],
      ['se', 17, 21],
      ['e_hub', 20, 10],
    ];
    expect(splitRiverScenario.nodes).toHaveLength(14);
    for (const [id, x, y] of junctions) {
      expect(splitRiverScenario.nodes.find((n) => n.id === id)).toEqual({ id, x, y });
    }

    const links: [string, string][] = [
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
    expect(splitRiverScenario.edges).toHaveLength(links.length * 2);
    const centralBridge = new Set(['cw>ce', 'ce>cw']);
    const southBridge = new Set(['sw>se', 'se>sw']);
    for (const [a, b] of links) {
      const forward = edgeBetween(splitRiverScenario, a, b);
      const backward = edgeBetween(splitRiverScenario, b, a);
      const key = `${a}>${b}`;
      if (centralBridge.has(key)) {
        expect(forward.lengthTicks).toBe(54);
        expect(forward.capacity).toBe(3);
      } else if (southBridge.has(key)) {
        expect(forward.lengthTicks).toBe(54);
        expect(forward.capacity).toBe(1);
      } else {
        expect(forward.lengthTicks).toBe(manhattan(splitRiverScenario, a, b) * 2);
        expect(forward.capacity).toBe(4);
      }
      expect(backward.lengthTicks).toBe(forward.lengthTicks);
      expect(backward.capacity).toBe(forward.capacity);
    }
  });

  it('has the two crossings, each pairing the two directions of its bridge', () => {
    expect(splitRiverScenario.crossings.map((c) => c.id)).toEqual(['bridge_central', 'bridge_south']);
    const pairs: Record<string, [string, string]> = {
      bridge_central: ['cw', 'ce'],
      bridge_south: ['sw', 'se'],
    };
    for (const crossing of splitRiverScenario.crossings) {
      expect(crossing.edges).toHaveLength(2);
      const [aId, bId] = crossing.edges;
      const a = edgeById(aId!);
      const b = edgeById(bId!);
      if (!a || !b) throw new Error('crossing edge missing');
      expect([a.from, a.to]).toEqual(pairs[crossing.id]);
      expect([b.from, b.to]).toEqual([a.to, a.from]);
    }
  });

  it('has the belt and the six lanes from the starter table', () => {
    expect(splitRiverScenario.belts).toEqual([
      { from: 'mine_iron', to: 'smelter', item: 'iron_ore', intervalTicks: 20 },
    ]);
    expect(splitRiverScenario.lanes).toEqual([
      { id: 'cu', item: 'copper_ore', from: 'mine_copper', to: 'refinery' },
      { id: 'pl', item: 'plate', from: 'smelter', to: 'mill' },
      { id: 'wi', item: 'wire', from: 'refinery', to: 'assembly' },
      { id: 'ge', item: 'gear', from: 'mill', to: 'assembly' },
      { id: 'mo', item: 'module', from: 'assembly', to: 'dock' },
      { id: 'bk', item: 'copper_ore', from: 'mine_backup', to: 'refinery' },
    ]);
  });

  it('is referentially consistent with unique ids', () => {
    const nodes = nodeIds();
    const machines = machineIds();
    const edges = new Set(splitRiverScenario.edges.map((e) => e.id));
    const unique = (ids: string[]) => new Set(ids).size === ids.length;

    expect(unique(splitRiverScenario.nodes.map((n) => n.id))).toBe(true);
    expect(unique(splitRiverScenario.machines.map((m) => m.id))).toBe(true);
    expect(unique(splitRiverScenario.edges.map((e) => e.id))).toBe(true);
    expect(unique(splitRiverScenario.lanes.map((l) => l.id))).toBe(true);
    expect(unique(splitRiverScenario.crossings.map((c) => c.id))).toBe(true);

    for (const edge of splitRiverScenario.edges) {
      expect(nodes.has(edge.from)).toBe(true);
      expect(nodes.has(edge.to)).toBe(true);
      expect(edges.has(edge.id)).toBe(true);
      expect(edge.lengthTicks).toBeGreaterThan(0);
    }
    for (const machine of splitRiverScenario.machines) expect(nodes.has(machine.node)).toBe(true);
    for (const belt of splitRiverScenario.belts) {
      expect(machines.has(belt.from)).toBe(true);
      expect(machines.has(belt.to)).toBe(true);
    }
    for (const lane of splitRiverScenario.lanes) {
      expect(machines.has(lane.from)).toBe(true);
      expect(machines.has(lane.to)).toBe(true);
    }
    for (const crossing of splitRiverScenario.crossings) {
      for (const edge of crossing.edges) expect(edges.has(edge)).toBe(true);
    }
    expect(nodes.has(splitRiverScenario.fleet.startNode)).toBe(true);
  });

  it('gives the starter central and south route distances in ticks', () => {
    // Starter table: copper 27 cells via central vs 39 via south; plates 22 vs 36.
    const copperCentral =
      manhattan(splitRiverScenario, 'mine_copper', 'w_hub') +
      manhattan(splitRiverScenario, 'w_hub', 'cw') +
      manhattan(splitRiverScenario, 'cw', 'ce') +
      manhattan(splitRiverScenario, 'ce', 'e_hub') +
      manhattan(splitRiverScenario, 'e_hub', 'refinery');
    const copperSouth =
      manhattan(splitRiverScenario, 'mine_copper', 'sw') +
      manhattan(splitRiverScenario, 'sw', 'se') +
      manhattan(splitRiverScenario, 'se', 'mill') +
      manhattan(splitRiverScenario, 'mill', 'e_hub') +
      manhattan(splitRiverScenario, 'e_hub', 'refinery');
    const plateCentral =
      manhattan(splitRiverScenario, 'smelter', 'w_hub') +
      manhattan(splitRiverScenario, 'w_hub', 'cw') +
      manhattan(splitRiverScenario, 'cw', 'ce') +
      manhattan(splitRiverScenario, 'ce', 'e_hub') +
      manhattan(splitRiverScenario, 'e_hub', 'mill');
    const plateSouth =
      manhattan(splitRiverScenario, 'smelter', 'w_hub') +
      manhattan(splitRiverScenario, 'w_hub', 'sw') +
      manhattan(splitRiverScenario, 'sw', 'se') +
      manhattan(splitRiverScenario, 'se', 'mill');
    expect([copperCentral, copperSouth, plateCentral, plateSouth]).toEqual([27, 39, 22, 36]);
  });
});

describe('Split River warm start (WP2 step 1)', () => {
  it('runs 2,400 ticks under default settings and exports modules', () => {
    const state = buildSplitRiverWarmStart(1);
    expect(state.tick).toBe(2400);
    expect(state.exports).toBeGreaterThan(0);
    expect(state.controllerFaults).toBe(0);
    expect(state.settings).toEqual({
      lanes: splitRiverScenario.lanes.map((lane) => ({ lane: lane.id, weight: 5, minUnits: 0 })),
      powerOrder: splitRiverScenario.machines.map((m) => m.id),
      backup: { enabled: false, minBatteryPct: 0 },
      routing: 'shortest',
      avoid: [],
    });
    expect(state.battery).toBeGreaterThan(0);
  });

  it('produces a stable hash across independent builds', () => {
    const a = buildSplitRiverWarmStart(1);
    const b = buildSplitRiverWarmStart(1);
    expect(hash(a)).toBe(hash(b));
    expect(hash(a)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('keeps the backup mine disabled and main machines powered in the warm state', () => {
    const state = buildSplitRiverWarmStart(1);
    const backup = state.machines[splitRiverScenario.machines.findIndex((m) => m.id === 'mine_backup')]!;
    expect(backup.enabled).toBe(false);
    expect(backup.status).toBe('disabled');
    const dock = state.machines[splitRiverScenario.machines.findIndex((m) => m.id === 'dock')]!;
    expect(dock.status).not.toBe('unpowered');
  });
});
