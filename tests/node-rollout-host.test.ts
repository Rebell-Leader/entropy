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

  it('accepts dispatch_example.js with decide + assign and rejects assign_bad.js by fault budget', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const good = await host.evaluate({
      snapshot: warm,
      controller: codeController('dispatch_example'),
      horizon: 1200,
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.faults).toBe(0);
      expect(good.summary.exports).toBeGreaterThan(0);
    }
    const bad = await host.evaluate({
      snapshot: warm,
      controller: codeController('assign_bad'),
      horizon: 1200,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toContain('fault budget');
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
