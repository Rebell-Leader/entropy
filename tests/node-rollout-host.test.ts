/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import type { Controller, Policy } from '../src/contracts';
import { NodeRolloutHost } from '../src/hosts';
import { splitRiverScenario } from '../src/scenarios/split-river';
import { buildSplitRiverWarmStart } from '../src/scenarios/split-river';
import { createWorld, defaultSettings } from '../src/sim';

const fixtureSources = import.meta.glob('../server/fixtures/controllers/*.js', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function fixtureSource(name: string): string {
  const source = fixtureSources[`../server/fixtures/controllers/${name}.js`];
  if (source === undefined) throw new Error(`missing fixture ${name}.js`);
  return source;
}

function codeController(name: string): Controller {
  return { kind: 'code', code: fixtureSource(name) };
}

const warm = buildSplitRiverWarmStart(1);

class FakeNodeWorker {
  terminated = false;
  private readonly listeners = new Map<string, ((...args: any[]) => void)[]>();

  on(event: string, listener: (...args: any[]) => void): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
  }

  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }

  terminate(): Promise<void> {
    this.terminated = true;
    return Promise.resolve();
  }
}

function fakeSummary(exports: number) {
  return {
    exports,
    exportsByWindow: [exports],
    minBatteryPct: 50,
    stalledUnitTicks: 0,
    energyPerExport: 1,
    machines: [],
    lanes: [],
    crossings: [],
    finalHash: '00000000',
  };
}

describe('NodeRolloutHost (WP3 step 4, rules X5–X8)', () => {
  it('evaluates default.js through the worker pipeline', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('default'),
      horizon: 1200,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.faults).toBe(0);
      expect(outcome.summary.exports).toBeGreaterThan(0);
      expect(outcome.summary.finalHash).toMatch(/^[0-9a-f]{8}$/);
    }
    host.dispose();
  }, 20_000);

  it('rejects throws.js with a smoke reason (X5)', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('throws'),
      horizon: 1200,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toContain('smoke test');
      expect(outcome.reason).toContain('fixture throws');
    }
    host.dispose();
  }, 20_000);

  it('rejects nondeterministic.js with a determinism reason (X6)', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('nondeterministic'),
      horizon: 1200,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toContain('determinism');
    host.dispose();
  }, 20_000);

  it('rejects bad_output.js with a fault budget reason (X8)', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('bad_output'),
      horizon: 1200,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toContain('fault budget');
      expect(outcome.reason).toContain('120');
    }
    host.dispose();
  }, 20_000);

  it('rejects escape_template.js with the template-literal reason (X3)', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('escape_template'),
      horizon: 1200,
    });
    expect(outcome).toEqual({ ok: false, reason: 'banned: template literal' });
    host.dispose();
  }, 20_000);

  it('shadows process and navigator so escape_global.js passes with zero faults (X4)', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('escape_global'),
      horizon: 1200,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.faults).toBe(0);
      expect(outcome.summary.exports).toBeGreaterThan(0);
    }
    host.dispose();
  }, 20_000);

  it('disables generator constructors so escape_generator.js cannot build code from a string (X4)', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('escape_generator'),
      horizon: 1200,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.faults).toBe(0);
      expect(outcome.summary.exports).toBeGreaterThan(0);
    }
    host.dispose();
  }, 20_000);

  it('times out hangs.js within 3.5 s and the host still works afterwards (X7)', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const start = performance.now();
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: codeController('hangs'),
      horizon: 1200,
    });
    const elapsed = performance.now() - start;
    expect(outcome).toEqual({ ok: false, reason: 'timeout' });
    expect(elapsed).toBeLessThan(3500);

    const next = await host.evaluate({
      snapshot: warm,
      controller: codeController('default'),
      horizon: 1200,
    });
    expect(next.ok).toBe(true);
    host.dispose();
  }, 20_000);

  it('evaluates policy controllers through the same worker pipeline', async () => {
    const host = new NodeRolloutHost('split-river');
    const policy: Policy = {
      v: 1,
      name: 'backup-always',
      base: {
        ...defaultSettings(splitRiverScenario),
        backup: { enabled: true, minBatteryPct: 0 },
      },
      rules: [],
    };
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: { kind: 'policy', policy },
      horizon: 1200,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.summary.minBatteryPct).toBe(0);
      expect(outcome.faults).toBe(0);
    }
    host.dispose();
  }, 20_000);

  it('does not count worker start-up against the 3 s running timeout', async () => {
    const worker = new FakeNodeWorker();
    let created = 0;
    const host = new NodeRolloutHost(splitRiverScenario, {
      workerFactory: () => {
        created += 1;
        setTimeout(() => {
          worker.emit('message', { type: 'started' });
          setTimeout(
            () => worker.emit('message', { ok: true, summary: fakeSummary(12), faults: 0 }),
            0,
          );
        }, 4000);
        return worker;
      },
    });
    const started = performance.now();
    const outcome = await host.evaluate({
      snapshot: warm,
      controller: {
        kind: 'policy',
        policy: {
          v: 1,
          name: 'default',
          base: defaultSettings(splitRiverScenario),
          rules: [],
        },
      },
      horizon: 100,
    });
    const elapsed = performance.now() - started;
    expect(created).toBe(1);
    expect(outcome.ok).toBe(true);
    expect(elapsed).toBeGreaterThanOrEqual(3900);
    expect(worker.terminated).toBe(true);
    host.dispose();
  }, 15_000);

  it('rejects invalid horizons and evaluation after dispose', async () => {
    const host = new NodeRolloutHost('split-river');
    const snapshot = createWorld(splitRiverScenario, 1);
    for (const horizon of [0, -1, 1.5]) {
      expect(
        await host.evaluate({
          snapshot,
          controller: codeController('default'),
          horizon,
        }),
      ).toEqual({ ok: false, reason: 'invalid_horizon' });
    }
    host.dispose();
    expect(
      await host.evaluate({
        snapshot,
        controller: codeController('default'),
        horizon: 100,
      }),
    ).toEqual({ ok: false, reason: 'disposed' });
  }, 20_000);
});
