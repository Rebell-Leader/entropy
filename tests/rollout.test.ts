import { describe, expect, it } from 'vitest';
import type { Controller, Policy, RolloutSummary } from '../src/contracts';
import { LocalRolloutHost } from '../src/hosts';
import { getScenario } from '../src/scenarios';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { tinyScenario } from '../src/scenarios/tiny';
import { compareRollouts, rankRollouts, rollout, runRollout } from '../src/search';
import { createWorld, defaultSettings, hash, policyController } from '../src/sim';

const noopDecide = () => ({});

function policySummary(overrides: Partial<RolloutSummary> = {}): RolloutSummary {
  return {
    exports: 10,
    exportsByWindow: [10],
    minBatteryPct: 50,
    stalledUnitTicks: 0,
    energyPerExport: 1,
    machines: [],
    lanes: [],
    crossings: [],
    finalHash: '00000000',
    ...overrides,
  };
}

describe('rollout (WP3 step 1)', () => {
  it('matches hand-checked summary values on the tiny scenario', () => {
    const snapshot = createWorld(tinyScenario, 1);
    const before = hash(snapshot);
    const summary = rollout(tinyScenario, snapshot, noopDecide, 200);

    expect(summary).toEqual({
      exports: 4,
      exportsByWindow: [0, 4],
      minBatteryPct: 100,
      stalledUnitTicks: 0,
      energyPerExport: 204.25,
      machines: [
        { id: 'mine_t', runningPct: 100, starvedPct: 0, blockedPct: 0, unpoweredPct: 0 },
        { id: 'smelter_t', runningPct: 69.5, starvedPct: 30.5, blockedPct: 0, unpoweredPct: 0 },
        { id: 'dock_t', runningPct: 1, starvedPct: 99, blockedPct: 0, unpoweredPct: 0 },
      ],
      lanes: [{ id: 'pl', trips: 2, avgTripTicks: 26.5 }],
      crossings: [{ id: 'bridge_tiny', peakQueue: 0 }],
      finalHash: '11062989',
    });
    expect(hash(snapshot)).toBe(before);
  });

  it('resets stats on the fork so the summary covers only the horizon', () => {
    const warm = buildSplitRiverWarmStart(1);
    const before = hash(warm);
    const summary = rollout(splitRiverScenario, warm, noopDecide, 1200);

    expect(hash(warm)).toBe(before);
    expect(summary.exports).toBe(29);
    expect(summary.exportsByWindow).toHaveLength(12);
    expect(summary.exportsByWindow.reduce((sum, value) => sum + value, 0)).toBe(29);
    expect(summary.minBatteryPct).toBe(46);
    expect(summary.machines.map((machine) => machine.id)).toEqual(
      splitRiverScenario.machines.map((machine) => machine.id),
    );
    expect(summary.lanes.map((lane) => lane.id)).toEqual(
      splitRiverScenario.lanes.map((lane) => lane.id),
    );
    expect(summary.crossings.map((crossing) => crossing.id)).toEqual(
      splitRiverScenario.crossings.map((crossing) => crossing.id),
    );
  });

  it('returns zero lane averages for lanes with no trips and handles zero exports', () => {
    const snapshot = createWorld(tinyScenario, 1);
    snapshot.settings.lanes[0]!.weight = 0;
    const summary = rollout(tinyScenario, snapshot, noopDecide, 100);
    expect(summary.exports).toBe(0);
    expect(summary.energyPerExport).toBeGreaterThan(0);
    expect(summary.lanes).toEqual([{ id: 'pl', trips: 0, avgTripTicks: 0 }]);
  });

  it('counts decide faults during the rollout as a delta from the snapshot', () => {
    const snapshot = createWorld(tinyScenario, 1);
    snapshot.controllerFaults = 2;
    const run = runRollout(
      tinyScenario,
      snapshot,
      () => {
        throw new Error('boom');
      },
      100,
    );
    expect(run.faults).toBe(10);
    expect(run.state.controllerFaults).toBe(12);
    expect(run.summary.exports).toBe(0);
    expect(run.summary.stalledUnitTicks).toBeGreaterThanOrEqual(0);
  });

  it('uses the policy controller decide through the same rollout path', () => {
    const snapshot = createWorld(tinyScenario, 1);
    const policy: Policy = {
      v: 1,
      name: 'tiny-default',
      base: defaultSettings(tinyScenario),
      rules: [],
    };
    const summary = rollout(tinyScenario, snapshot, policyController(policy), 200);
    expect(summary.exports).toBe(4);
    expect(summary.finalHash).toBe('11062989');
  });
});

describe('rank (WP3 step 1)', () => {
  it('ranks exports descending, then stalled unit-ticks ascending, then energy/export ascending', () => {
    const highExports = policySummary({ exports: 12 });
    const lowExports = policySummary({ exports: 10 });
    expect(compareRollouts(highExports, lowExports)).toBeLessThan(0);
    expect(compareRollouts(lowExports, highExports)).toBeGreaterThan(0);

    const fewerStalled = policySummary({ exports: 10, stalledUnitTicks: 1 });
    const moreStalled = policySummary({ exports: 10, stalledUnitTicks: 2 });
    expect(compareRollouts(fewerStalled, moreStalled)).toBeLessThan(0);

    const lessEnergy = policySummary({ exports: 10, stalledUnitTicks: 1, energyPerExport: 1.5 });
    const moreEnergy = policySummary({ exports: 10, stalledUnitTicks: 1, energyPerExport: 2 });
    expect(compareRollouts(lessEnergy, moreEnergy)).toBeLessThan(0);

    expect(compareRollouts(policySummary(), policySummary())).toBe(0);
  });

  it('returns a sorted copy and keeps input order for ties', () => {
    const items = [
      { id: 'b', rollout: policySummary({ exports: 10, finalHash: 'bbbbbbbb' }) },
      { id: 'a', rollout: policySummary({ exports: 10, finalHash: 'aaaaaaaa' }) },
      { id: 'c', rollout: policySummary({ exports: 11, finalHash: 'cccccccc' }) },
    ];
    const ranked = rankRollouts(items);
    expect(ranked.map((item) => item.id)).toEqual(['c', 'b', 'a']);
    expect(items.map((item) => item.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('LocalRolloutHost (WP3 step 1)', () => {
  const tinyDefaultPolicy: Policy = {
    v: 1,
    name: 'tiny-default',
    base: defaultSettings(tinyScenario),
    rules: [],
  };

  it('evaluates a policy controller and matches the direct rollout', async () => {
    const host = new LocalRolloutHost('tiny');
    const snapshot = createWorld(tinyScenario, 1);
    const before = hash(snapshot);
    const controller: Controller = { kind: 'policy', policy: tinyDefaultPolicy };

    const outcome = await host.evaluate({ snapshot, controller, horizon: 200 });
    const direct = rollout(tinyScenario, snapshot, policyController(tinyDefaultPolicy), 200);

    expect(outcome).toEqual({ ok: true, summary: direct, faults: 0 });
    expect(hash(snapshot)).toBe(before);
    host.dispose();
  });

  it('accepts a Scenario instance and applies policy rules', async () => {
    const host = new LocalRolloutHost(tinyScenario);
    const snapshot = createWorld(tinyScenario, 1);
    const noHaul: Policy = {
      v: 1,
      name: 'no-haul',
      base: {
        ...defaultSettings(tinyScenario),
        lanes: [{ lane: 'pl', weight: 0, minUnits: 0 }],
      },
      rules: [],
    };
    const outcome = await host.evaluate({
      snapshot,
      controller: { kind: 'policy', policy: noHaul },
      horizon: 200,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.summary.exports).toBe(0);
      expect(outcome.faults).toBe(0);
    }
    host.dispose();
  });

  it('rejects code controllers, invalid controllers and invalid horizons', async () => {
    const host = new LocalRolloutHost('tiny');
    const snapshot = createWorld(tinyScenario, 1);

    expect(
      await host.evaluate({
        snapshot,
        controller: { kind: 'code', code: 'function decide(obs) { return {}; }' },
        horizon: 100,
      }),
    ).toEqual({ ok: false, reason: 'code_not_supported' });

    expect(
      await host.evaluate({
        snapshot,
        controller: { kind: 'policy', policy: {} } as unknown as Controller,
        horizon: 100,
      }),
    ).toEqual({ ok: false, reason: 'invalid_controller' });

    for (const horizon of [0, -1, 1.5]) {
      expect(
        await host.evaluate({
          snapshot,
          controller: { kind: 'policy', policy: tinyDefaultPolicy },
          horizon,
        }),
      ).toEqual({ ok: false, reason: 'invalid_horizon' });
    }
    host.dispose();
  });

  it('rejects evaluation after dispose and unknown scenario ids', async () => {
    expect(() => new LocalRolloutHost('missing')).toThrow();
    const host = new LocalRolloutHost('tiny');
    host.dispose();
    expect(
      await host.evaluate({
        snapshot: createWorld(tinyScenario, 1),
        controller: { kind: 'policy', policy: tinyDefaultPolicy },
        horizon: 100,
      }),
    ).toEqual({ ok: false, reason: 'disposed' });
    expect(getScenario('tiny')).toBe(tinyScenario);
  });
});
