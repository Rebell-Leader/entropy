import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type { Assign, AssignOption, AssignUnit, Scenario, WorldState } from '../src/contracts';
import { createWorld, fork, hash, stepDispatch, tick } from '../src/sim';
import { tinyScenario } from '../src/scenarios/tiny';

function scenarioWithTwoLanes(): Scenario {
  const base = tinyScenario.lanes[0]!;
  return {
    ...tinyScenario,
    lanes: [base, { ...base, id: 'pl2' }],
  };
}

function readyState(scenario: Scenario): WorldState {
  const state = createWorld(scenario, 1);
  state.machines[1]!.out[0]!.stock = 8;
  state.machines[2]!.in[0]!.stock = 0;
  state.units[0]!.at = { kind: 'node', node: 'n_east' };
  state.units[1]!.at = { kind: 'node', node: 'n_east' };
  state.units[0]!.job = null;
  state.units[1]!.job = null;
  state.units[0]!.cargo = null;
  state.units[1]!.cargo = null;
  return state;
}

describe('dispatch assign function (WP10 step 2)', () => {
  it('uses a returned eligible lane and its qty', () => {
    const scenario = scenarioWithTwoLanes();
    const state = readyState(scenario);
    stepDispatch(scenario, state, () => 'pl2');
    expect(state.units[0]!.job?.lane).toBe('pl2');
    expect(state.units[0]!.job?.qty).toBe(4);
    expect(state.controllerFaults).toBe(0);
  });

  it('falls back to the built-in rule for null', () => {
    const scenario = scenarioWithTwoLanes();
    const state = readyState(scenario);
    stepDispatch(scenario, state, () => null);
    expect(state.units[0]!.job?.lane).toBe('pl');
    expect(state.controllerFaults).toBe(0);
  });

  it('counts one fault and falls back on an unknown lane or a throw', () => {
    const invalidScenario = scenarioWithTwoLanes();
    const invalidState = readyState(invalidScenario);
    stepDispatch(invalidScenario, invalidState, () => 'missing');
    expect(invalidState.units[0]!.job?.lane).toBe('pl');
    expect(invalidState.controllerFaults).toBe(2);

    const throwScenario = scenarioWithTwoLanes();
    const throwState = readyState(throwScenario);
    stepDispatch(throwScenario, throwState, () => {
      throw new Error('bad assign');
    });
    expect(throwState.units[0]!.job?.lane).toBe('pl');
    expect(throwState.controllerFaults).toBe(2);
  });

  it('passes frozen unit/options/obs and builds obs once per tick', () => {
    const scenario = scenarioWithTwoLanes();
    const state = readyState(scenario);
    const seenObs: unknown[] = [];
    const units: AssignUnit[] = [];
    const optionsLists: (readonly AssignOption[])[] = [];
    const assign: Assign = (unit, options, obs) => {
      expect(Object.isFrozen(unit)).toBe(true);
      expect(Object.isFrozen(options)).toBe(true);
      expect(Object.isFrozen(obs)).toBe(true);
      for (let i = 0; i < options.length; i++) {
        expect(Object.isFrozen(options[i]!)).toBe(true);
      }
      expect(options.map((option) => option.lane)).toEqual(['pl', 'pl2']);
      seenObs.push(obs);
      units.push(unit);
      optionsLists.push(options);
      return null;
    };
    stepDispatch(scenario, state, assign);
    expect(units).toHaveLength(2);
    expect(optionsLists).toHaveLength(2);
    expect(seenObs[0]).toBe(seenObs[1]);
  });

  it('keeps hashes unchanged for controllers without assign', () => {
    const withUndefined = createWorld(tinyScenario, 7);
    const without = createWorld(tinyScenario, 7);
    for (let t = 0; t < 200; t++) {
      tick(tinyScenario, withUndefined, { aetherite: null }, () => ({}), undefined);
      tick(tinyScenario, without, { aetherite: null }, () => ({}));
    }
    expect(hash(withUndefined)).toBe(hash(without));
  });

  it('holds I1-I10 with a random valid assign', async () => {
    const validAssign: Assign = (unit, options, obs) => {
      if (options.length === 0) return null;
      const pick = (unit.id * 7 + obs.tick) % (options.length + 1);
      return pick === options.length ? null : options[pick]!.lane;
    };
    const run = (seed: number): WorldState => {
      const state = createWorld(tinyScenario, seed);
      for (let t = 0; t < 220; t++) {
        tick(tinyScenario, state, { aetherite: null }, () => ({}), validAssign);
        if (state.battery < 0) throw new Error('I1 battery');
        for (let e = 0; e < state.edgeLoad.length; e++) {
          if (state.edgeLoad[e]! < 0 || state.edgeLoad[e]! > tinyScenario.edges[e]!.capacity) {
            throw new Error('I1/I3 edgeLoad');
          }
        }
        if (state.battery > tinyScenario.power.batteryCap) throw new Error('I3 battery cap');
        for (let m = 0; m < state.machines.length; m++) {
          const machine = state.machines[m]!;
          const def = tinyScenario.machines[m]!;
          for (let b = 0; b < machine.out.length; b++) {
            const buf = machine.out[b]!;
            if (buf.stock < 0 || buf.reserved < 0 || buf.reserved > buf.stock) {
              throw new Error('I1/I2 out buffer');
            }
          }
          for (let b = 0; b < machine.in.length; b++) {
            const buf = machine.in[b]!;
            if (
              buf.stock < 0 ||
              buf.reserved < 0 ||
              buf.stock + buf.reserved > def.bufferCap
            ) {
              throw new Error('I1/I2 in buffer');
            }
          }
        }
        for (const unit of state.units) {
          if (unit.cargo !== null && unit.job === null) throw new Error('I10 cargo without job');
          if (unit.job !== null && unit.job.qty < 1) throw new Error('I5 job qty');
        }
      }
      return state;
    };

    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000 }), (seed) => {
        const first = run(seed);
        const second = run(seed);
        expect(hash(first)).toBe(hash(second));
        const child = fork(first);
        const before = hash(first);
        tick(tinyScenario, child, { aetherite: null }, () => ({}), validAssign);
        expect(hash(first)).toBe(before);
      }),
      { numRuns: 10 },
    );
  });
});
