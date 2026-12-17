import { describe, expect, it } from 'vitest';
import { createWorld, stepPower, stepStats, tick } from '../src/sim';
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };
const noopDecide = () => ({});

describe('step 9 stats', () => {
  it('records exports in 100-tick windows whose sum equals total exports', () => {
    const state = createWorld(tinyScenario, 5);
    for (let t = 0; t < 250; t++) tick(tinyScenario, state, physics, noopDecide);

    expect(state.exports).toBeGreaterThan(0);
    expect(state.stats.exportsByWindow).toHaveLength(3);
    const sum = state.stats.exportsByWindow.reduce((a, b) => a + b, 0);
    expect(sum).toBe(state.exports);
  });

  it('tracks minBattery, stalledUnitTicks, machineTicks and crossingPeakQueue', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 150; // window 1
    state.battery = 300;
    state.exports = 5;
    state.machines[0]!.status = 'running';
    state.machines[1]!.status = 'starved';
    state.machines[2]!.status = 'blocked';
    state.units[0]!.wait = 4;
    state.units[1]!.wait = 0;
    state.units[0]!.at = { kind: 'node', node: 'n_west' };
    state.units[0]!.job = {
      lane: 'pl',
      qty: 1,
      phase: 'to_source',
      path: ['e_west_east'],
      busyUntil: 0,
    };

    stepStats(tinyScenario, state);

    expect(state.stats.minBattery).toBe(300);
    expect(state.stats.exportsByWindow).toEqual([0, 5]);
    expect(state.stats.stalledUnitTicks).toBe(1);
    expect(state.stats.machineTicks[0]!.running).toBe(1);
    expect(state.stats.machineTicks[1]!.starved).toBe(1);
    expect(state.stats.machineTicks[2]!.blocked).toBe(1);
    expect(state.stats.laneTripTicks[0]).toBe(1);
    expect(state.stats.crossingPeakQueue[0]).toBe(1);

    // A later lower battery and another queued unit update the minimum and peak.
    state.tick = 151;
    state.battery = 250;
    state.units[1]!.at = { kind: 'node', node: 'n_west' };
    state.units[1]!.job = {
      lane: 'pl',
      qty: 1,
      phase: 'to_source',
      path: ['e_west_east'],
      busyUntil: 0,
    };
    stepStats(tinyScenario, state);
    expect(state.stats.minBattery).toBe(250);
    expect(state.stats.crossingPeakQueue[0]).toBe(2);
  });

  it('counts energy used when power is granted', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 150; // night: firm 6, solar 0
    state.battery = 10;
    state.effects = [{ id: 'cut', kind: 'cut_power', target: 'firm', value: 50, untilTick: 200 }];
    state.machines[1]!.in[0]!.stock = 2; // smelter can start

    const powered = stepPower(tinyScenario, state);
    expect(powered).toEqual([true, true, false]);
    expect(state.stats.energyUsed).toBe(5); // mine 2 + smelter 3
  });

  it('counts completed lane trips and active trip ticks', () => {
    const state = createWorld(tinyScenario, 7);
    for (let t = 0; t < 300; t++) tick(tinyScenario, state, physics, noopDecide);
    expect(state.stats.laneTrips[0]).toBeGreaterThan(0);
    expect(state.stats.laneTripTicks[0]).toBeGreaterThanOrEqual(state.stats.laneTrips[0]!);
  });
});
