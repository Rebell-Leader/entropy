import { describe, expect, it } from 'vitest';
import { createWorld, defaultSettings, fork, hash, tick } from '../src/sim';
import { normalizeSeed, xorshift32 } from '../src/sim/rng';
import { tinyScenario } from '../src/scenarios/tiny';
import type { WorldState } from '../src/contracts';

const noopDecide = () => null;
const physics = { aetherite: null };

/** Hashes at every checkpoint (every 100 ticks, docs/03 §2) for `ticks` no-op ticks. */
function checkpointHashes(seed: number, ticks: number): number[] {
  const state = createWorld(tinyScenario, seed);
  const hashes: number[] = [parseInt(hash(state), 16)];
  for (let t = 1; t <= ticks; t++) {
    tick(tinyScenario, state, physics, noopDecide);
    if (t % 100 === 0) hashes.push(parseInt(hash(state), 16));
  }
  return hashes;
}

/** Same content as the state, but every object's key insertion order reversed. */
function reverseKeyOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeyOrder);
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).reverse();
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) out[k] = reverseKeyOrder(v);
    return out;
  }
  return value;
}

describe('xorshift32 (state.rng)', () => {
  it('follows the xorshift32 (13, 17, 5) sequence from seed 1', () => {
    let x = 1;
    const expected = [270369, 67634689, 2647435461, 307599695];
    for (const value of expected) {
      x = xorshift32(x);
      expect(x).toBe(value);
    }
  });

  it('always stays inside uint32 and never reaches zero from a non-zero state', () => {
    let x = normalizeSeed(1);
    for (let i = 0; i < 1_000; i++) {
      x = xorshift32(x);
      expect(Number.isInteger(x)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(0xffffffff);
      expect(x).not.toBe(0);
    }
  });

  it('is a bijection on non-zero states', () => {
    const seen = new Set<number>();
    let x = normalizeSeed(7);
    for (let i = 0; i < 500; i++) {
      x = xorshift32(x);
      expect(seen.has(x)).toBe(false);
      seen.add(x);
    }
  });

  it('normalizes the seed to a non-zero uint32', () => {
    expect(normalizeSeed(0)).toBe(0x9e3779b9);
    expect(normalizeSeed(1)).toBe(1);
    expect(normalizeSeed(-1)).toBe(0xffffffff);
    expect(normalizeSeed(0.5)).toBe(0x9e3779b9); // 0.5 >>> 0 truncates to 0, then the fallback
  });
});

describe('createWorld', () => {
  it('builds state matching the scenario', () => {
    const state = createWorld(tinyScenario, 42);

    expect(state.tick).toBe(0);
    expect(state.revision).toBe(0);
    expect(state.rng).toBe(normalizeSeed(42));

    expect(state.machines).toHaveLength(tinyScenario.machines.length);
    tinyScenario.machines.forEach((def, i) => {
      const machine = state.machines[i]!;
      expect(machine.enabled).toBe(def.startsEnabled);
      expect(machine.cycle).toBe(-1);
      expect(machine.in).toEqual(def.inputs.map((x) => ({ item: x.item, stock: 0, reserved: 0 })));
      expect(machine.out).toEqual(def.outputs.map((x) => ({ item: x.item, stock: 0, reserved: 0 })));
    });

    expect(state.units.map((u) => u.id)).toEqual([1, 2]);
    for (const unit of state.units) {
      expect(unit.at).toEqual({ kind: 'node', node: tinyScenario.fleet.startNode });
      expect(unit.cargo).toBeNull();
      expect(unit.job).toBeNull();
      expect(unit.wait).toBe(0);
    }

    expect(state.edgeLoad).toEqual(tinyScenario.edges.map(() => 0));
    expect(state.crossingOpen).toEqual(tinyScenario.crossings.map(() => true));
    expect(state.portBusyUntil).toEqual(tinyScenario.machines.map(() => 0));
    expect(state.effects).toEqual([]);
    expect(state.pending).toEqual([]);
    expect(state.seenCommandIds).toEqual([]);
    expect(state.controllerFaults).toBe(0);
    expect(state.exports).toBe(0);
  });

  it('starts with battery at capacity and non-negative stocks (I1, I3 at creation)', () => {
    const state = createWorld(tinyScenario, 1);
    expect(state.battery).toBe(tinyScenario.power.batteryCap);
    for (const machine of state.machines) {
      for (const buffer of [...machine.in, ...machine.out]) {
        expect(buffer.stock).toBeGreaterThanOrEqual(0);
        expect(buffer.reserved).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('fills stats arrays in scenario order', () => {
    const state = createWorld(tinyScenario, 1);
    expect(state.stats.exportsByWindow).toEqual([0]);
    expect(state.stats.minBattery).toBe(state.battery);
    expect(state.stats.stalledUnitTicks).toBe(0);
    expect(state.stats.energyUsed).toBe(0);
    expect(state.stats.machineTicks).toHaveLength(tinyScenario.machines.length);
    expect(state.stats.laneTrips).toEqual(tinyScenario.lanes.map(() => 0));
    expect(state.stats.laneTripTicks).toEqual(tinyScenario.lanes.map(() => 0));
    expect(state.stats.crossingPeakQueue).toEqual(tinyScenario.crossings.map(() => 0));
  });

  it('sets the default settings', () => {
    const state = createWorld(tinyScenario, 1);
    expect(state.settings).toEqual(defaultSettings(tinyScenario));
    expect(state.settings.routing).toBe('shortest');
    expect(state.settings.backup).toEqual({ enabled: false, minBatteryPct: 0 });
  });

  it('is deterministic in the seed: same seed, same hash; different seed, different hash', () => {
    const a = createWorld(tinyScenario, 123);
    const b = createWorld(tinyScenario, 123);
    const c = createWorld(tinyScenario, 124);
    expect(hash(a)).toBe(hash(b));
    expect(hash(a)).not.toBe(hash(c));
  });
});

describe('hash', () => {
  it('is stable for the same state', () => {
    const state = createWorld(tinyScenario, 9);
    expect(hash(state)).toBe(hash(state));
  });

  it('is an 8-digit hex string', () => {
    const state = createWorld(tinyScenario, 9);
    expect(hash(state)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('changes when the state changes', () => {
    const state = createWorld(tinyScenario, 9);
    const before = hash(state);
    tick(tinyScenario, state, physics, noopDecide);
    expect(hash(state)).not.toBe(before);
  });

  it('does not depend on object key insertion order', () => {
    const state = createWorld(tinyScenario, 9);
    const reordered = reverseKeyOrder(state) as WorldState;
    expect(hash(reordered)).toBe(hash(state));
  });
});

describe('fork', () => {
  it('returns an equal but independent copy', () => {
    const state = createWorld(tinyScenario, 5);
    const copy = fork(state);
    expect(copy).toEqual(state);
    expect(copy).not.toBe(state);
    expect(copy.machines).not.toBe(state.machines);

    copy.tick = 99;
    copy.machines[0]!.enabled = false;
    expect(state.tick).toBe(0);
    expect(state.machines[0]!.enabled).toBe(true);
  });

  it('has the same hash as the parent immediately after forking', () => {
    const state = createWorld(tinyScenario, 5);
    tick(tinyScenario, state, physics, noopDecide);
    expect(hash(fork(state))).toBe(hash(state));
  });

  it('I7: ticking the fork leaves the parent hash unchanged', () => {
    const parent = createWorld(tinyScenario, 5);
    for (let t = 0; t < 37; t++) tick(tinyScenario, parent, physics, noopDecide);
    const parentHash = hash(parent);

    const child = fork(parent);
    for (let t = 0; t < 120; t++) tick(tinyScenario, child, physics, noopDecide);
    expect(child.tick).toBe(157);
    expect(hash(parent)).toBe(parentHash);
    expect(hash(child)).not.toBe(parentHash);
  });
});

describe('I6: same scenario and command log give the same hash at every checkpoint', () => {
  it('matches across two independent runs', () => {
    expect(checkpointHashes(3, 350)).toEqual(checkpointHashes(3, 350));
  });

  it('separates runs with different seeds', () => {
    expect(checkpointHashes(3, 100)).not.toEqual(checkpointHashes(4, 100));
  });
});

describe('tick (WP1 step 4: steps 1, 3, 4, 5 wired)', () => {
  it('advances the clock by one and starts the mine on the first tick', () => {
    const state = createWorld(tinyScenario, 8);
    const before = hash(state);
    tick(tinyScenario, state, physics, noopDecide);
    expect(state.tick).toBe(1);
    expect(state.machines[0]!.cycle).toBe(0);
    expect(state.machines[0]!.status).toBe('running');
    expect(state.machines[1]!.status).toBe('starved');
    expect(state.machines[2]!.status).toBe('starved');
    expect(hash(state)).not.toBe(before);
  });
});
