import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorldState } from '../src/contracts';
import { LocalSimHost } from '../src/hosts/LocalSimHost';
import { createWorld, defaultSettings, fork, hash, tick } from '../src/sim';
import { getScenario } from '../src/scenarios';
import { splitRiverScenario } from '../src/scenarios/split-river';
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };

afterEach(() => {
  vi.useRealTimers();
});

describe('LocalSimHost (docs/08 §4)', () => {
  it('starts from the tiny scenario and returns an independent snapshot', async () => {
    const host = new LocalSimHost();
    host.setSpeed(0);
    await host.start({ scenarioId: 'tiny', seed: 1, snapshot: null });

    const snap = await host.snapshot();
    expect(snap.tick).toBe(0);
    expect(snap.machines).toHaveLength(tinyScenario.machines.length);

    snap.tick = 99;
    expect((await host.snapshot()).tick).toBe(0);
    host.dispose();
  });

  it('refuses a second controller under an existing id and keeps the active decide', async () => {
    const host = new LocalSimHost();
    host.setSpeed(0);
    await host.start({ scenarioId: 'split-river', seed: 1, snapshot: null });
    const active = {
      kind: 'policy' as const,
      policy: {
        v: 1 as const,
        name: 'active',
        base: defaultSettings(splitRiverScenario),
        rules: [],
      },
    };
    const replacement = {
      kind: 'policy' as const,
      policy: {
        v: 1 as const,
        name: 'replacement',
        base: { ...defaultSettings(splitRiverScenario), backup: { enabled: true, minBatteryPct: 0 } },
        rules: [],
      },
    };
    expect(await host.register('default', active)).toEqual({ ok: true, reason: null });
    expect(await host.register('default', replacement)).toEqual({
      ok: false,
      reason: 'duplicate_controller_id',
    });
    host.step();
    const snap = await host.snapshot();
    expect(snap.controllerId).toBe('default');
    expect(snap.settings.backup.enabled).toBe(false);
    host.dispose();
  });

  it('accepts a command and delivers state callbacks in tick order', async () => {
    const host = new LocalSimHost();
    host.setSpeed(0);
    await host.start({ scenarioId: 'tiny', seed: 1, snapshot: null });

    const seen: WorldState[] = [];
    const unsubscribe = host.onState((state) => seen.push(state));

    const result = await host.command({
      id: 'c1',
      expectedRevision: null,
      cmd: { kind: 'add_units', count: 2 },
    });
    expect(result).toEqual({ ok: true, effectiveTick: 1, revision: 1 });
    expect(seen).toHaveLength(0);

    host.step();
    host.step();
    host.step();

    expect(seen.map((state) => state.tick)).toEqual([1, 2, 3]);
    expect(seen[0]!.revision).toBe(1);
    expect(seen[0]!.units).toHaveLength(2);
    expect(seen[1]!.units).toHaveLength(4);
    expect(seen[0]!.tick).toBe(1);

    unsubscribe();
    host.step();
    expect(seen).toHaveLength(3);
    host.dispose();
  });

  it('runs a fixed 100 ms timestep and honours speed 0, 1, 2 and 4', async () => {
    vi.useFakeTimers();
    const host = new LocalSimHost();
    await host.start({ scenarioId: 'tiny', seed: 1, snapshot: null });

    const ticks: number[] = [];
    host.onState((state) => ticks.push(state.tick));

    vi.advanceTimersByTime(99);
    expect(ticks).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ticks).toEqual([1]);
    vi.advanceTimersByTime(300);
    expect(ticks).toEqual([1, 2, 3, 4]);

    host.setSpeed(0);
    vi.advanceTimersByTime(500);
    expect(ticks).toEqual([1, 2, 3, 4]);

    host.setSpeed(2);
    vi.advanceTimersByTime(100);
    expect(ticks).toEqual([1, 2, 3, 4, 5, 6]);

    host.setSpeed(4);
    vi.advanceTimersByTime(100);
    expect(ticks).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    host.dispose();
  });

  it('registers policy controllers and rejects unregistered or code controllers', async () => {
    const host = new LocalSimHost();
    host.setSpeed(0);
    await host.start({ scenarioId: 'tiny', seed: 1, snapshot: null });

    const policy = {
      v: 1 as const,
      name: 'test',
      base: defaultSettings(tinyScenario),
      rules: [],
    };
    expect(await host.register('ctrl1', { kind: 'policy', policy })).toEqual({
      ok: true,
      reason: null,
    });

    const codeRegistration = await host.register('code1', {
      kind: 'code',
      code: 'function decide(obs) { return {}; }',
    });
    expect(codeRegistration.ok).toBe(false);
    expect(typeof codeRegistration.reason).toBe('string');

    expect(
      await host.command({
        id: 's0',
        expectedRevision: 0,
        cmd: { kind: 'set_controller', controllerId: 'missing', candidateId: 'cand' },
      }),
    ).toEqual({ ok: false, reason: 'invalid_target' });

    expect(
      await host.command({
        id: 's1',
        expectedRevision: 0,
        cmd: { kind: 'set_controller', controllerId: 'ctrl1', candidateId: 'cand' },
      }),
    ).toEqual({ ok: true, effectiveTick: 1, revision: 0 });

    host.step();
    expect((await host.snapshot()).controllerId).toBe('default');
    host.step();
    expect((await host.snapshot()).controllerId).toBe('ctrl1');
    host.dispose();
  });

  it('resumes from a snapshot and matches a direct tick', async () => {
    const base = createWorld(tinyScenario, 7);
    tick(tinyScenario, base, physics, () => ({}));
    tick(tinyScenario, base, physics, () => ({}));
    const resume = fork(base);

    const host = new LocalSimHost();
    host.setSpeed(0);
    await host.start({ scenarioId: 'tiny', seed: 999, snapshot: resume });
    expect(hash(await host.snapshot())).toBe(hash(resume));

    host.step();
    const expected = fork(resume);
    tick(tinyScenario, expected, physics, () => ({}));
    expect(hash(await host.snapshot())).toBe(hash(expected));
    host.dispose();
  });

  it('stops timers and callbacks on dispose and rejects unknown scenarios', async () => {
    vi.useFakeTimers();
    const host = new LocalSimHost();
    await host.start({ scenarioId: 'tiny', seed: 1, snapshot: null });
    let calls = 0;
    host.onState(() => {
      calls += 1;
    });
    host.dispose();
    vi.advanceTimersByTime(1000);
    expect(calls).toBe(0);

    const other = new LocalSimHost();
    await expect(
      other.start({ scenarioId: 'missing', seed: 1, snapshot: null }),
    ).rejects.toThrow();
  });

  it('resolves tiny and split-river through getScenario and starts split-river', async () => {
    expect(getScenario('tiny')).toBe(tinyScenario);
    expect(getScenario('split-river')).toBe(splitRiverScenario);
    expect(getScenario('missing')).toBeNull();

    const host = new LocalSimHost();
    host.setSpeed(0);
    await host.start({ scenarioId: 'split-river', seed: 1, snapshot: null });
    const snap = await host.snapshot();
    expect(snap.machines).toHaveLength(splitRiverScenario.machines.length);
    expect(snap.units).toHaveLength(splitRiverScenario.fleet.haulers);
    host.dispose();
  });
});
