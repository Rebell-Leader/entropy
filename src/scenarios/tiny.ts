import type { Scenario } from '../contracts';

/**
 * Tiny test scenario (build/WP1-sim-core.md step 3): one mine, one smelter,
 * one dock-like sink, four nodes, one crossing, two haulers.
 *
 *   n_mine -- n_west ~~bridge~~ n_east -- n_dock
 *
 * `mine_t` sits at n_mine, `smelter_t` at n_east, `dock_t` at n_dock. A belt
 * feeds ore to the smelter; the single plate lane is the only road work and
 * crosses the bridge. Edge lengths follow the Split River convention of
 * Manhattan cells × 2.
 */
export const tinyScenario: Scenario = {
  id: 'tiny',
  version: 1,
  grid: { w: 13, h: 1 },
  nodes: [
    { id: 'n_mine', x: 0, y: 0 },
    { id: 'n_west', x: 4, y: 0 },
    { id: 'n_east', x: 8, y: 0 },
    { id: 'n_dock', x: 12, y: 0 },
  ],
  edges: [
    { id: 'e_mine_west', from: 'n_mine', to: 'n_west', lengthTicks: 8, capacity: 4 },
    { id: 'e_west_mine', from: 'n_west', to: 'n_mine', lengthTicks: 8, capacity: 4 },
    { id: 'e_west_east', from: 'n_west', to: 'n_east', lengthTicks: 8, capacity: 4 },
    { id: 'e_east_west', from: 'n_east', to: 'n_west', lengthTicks: 8, capacity: 4 },
    { id: 'e_east_dock', from: 'n_east', to: 'n_dock', lengthTicks: 8, capacity: 4 },
    { id: 'e_dock_east', from: 'n_dock', to: 'n_east', lengthTicks: 8, capacity: 4 },
  ],
  crossings: [{ id: 'bridge_tiny', edges: ['e_west_east', 'e_east_west'] }],
  machines: [
    {
      id: 'mine_t',
      kind: 'mine',
      node: 'n_mine',
      inputs: [],
      outputs: [{ item: 'iron_ore', qty: 2 }],
      cycleTicks: 40,
      draw: 2,
      bufferCap: 12,
      serviceTicks: 2,
      startsEnabled: true,
    },
    {
      id: 'smelter_t',
      kind: 'smelter',
      node: 'n_east',
      inputs: [{ item: 'iron_ore', qty: 2 }],
      outputs: [{ item: 'plate', qty: 2 }],
      cycleTicks: 40,
      draw: 3,
      bufferCap: 12,
      serviceTicks: 2,
      startsEnabled: true,
    },
    {
      id: 'dock_t',
      kind: 'dock',
      node: 'n_dock',
      inputs: [{ item: 'plate', qty: 1 }],
      outputs: [],
      cycleTicks: 0,
      draw: 0,
      bufferCap: 12,
      serviceTicks: 2,
      startsEnabled: true,
    },
  ],
  belts: [{ from: 'mine_t', to: 'smelter_t', item: 'iron_ore', intervalTicks: 20 }],
  lanes: [{ id: 'pl', item: 'plate', from: 'smelter_t', to: 'dock_t' }],
  fleet: { haulers: 2, startNode: 'n_east', cargoCap: 4 },
  power: { firm: 6, solar: 4, batteryCap: 600 },
  day: { lengthTicks: 200, lightTicks: 120 },
  limits: { maxRules: 6, maxConds: 3, cooldownTicks: 300 },
};
