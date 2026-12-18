/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import type { Controller, Policy, RolloutSummary } from '../src/contracts';
import { NodeRolloutHost } from '../src/hosts';
import { splitRiverScenario, buildSplitRiverWarmStart } from '../src/scenarios/split-river';
import { applyCommand, createWorld, defaultSettings, fork } from '../src/sim';

const FIXTURES = ['default', 'congestion', 'backup_guard'] as const;

const fixtureSources = import.meta.glob('../server/fixtures/controllers/*.js', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function fixtureSource(name: (typeof FIXTURES)[number]): string {
  const source = fixtureSources[`../server/fixtures/controllers/${name}.js`];
  if (source === undefined) throw new Error(`missing fixture ${name}.js`);
  return source;
}

function stripCommentsAndStrings(source: string): string {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < source.length) {
        const current = source[i]!;
        if (current === '\\') {
          i += 2;
          continue;
        }
        i += 1;
        if (current === quote) break;
      }
      out += ' ';
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

const BANNED = [
  'eval',
  'Function',
  'constructor',
  'prototype',
  '__proto__',
  'import',
  'require',
  'globalThis',
  'self',
  'window',
  'document',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'Worker',
  'postMessage',
  'setTimeout',
  'setInterval',
  'Date',
  'performance',
  'crypto',
  'random',
  'async',
  'await',
  'while',
  'do',
  'new',
  'this',
];

const BANNED_RE = new RegExp(`\\b(?:${BANNED.join('|')})\\b`, 'g');

describe('good fixture controller contract (WP2 step 2, docs/08 §2 and §5)', () => {
  it('all three fixture files exist with source length at most 8,000 characters', () => {
    for (const name of FIXTURES) {
      const source = fixtureSource(name);
      expect(source.length).toBeGreaterThan(0);
      expect(source.length).toBeLessThanOrEqual(8000);
    }
  });

  it('each fixture has exactly one top-level function decide(obs) and no other functions', () => {
    for (const name of FIXTURES) {
      const code = stripCommentsAndStrings(fixtureSource(name));
      const decideMatches = code.match(/\bfunction\s+decide\s*\(\s*obs\s*\)/g) ?? [];
      expect(decideMatches, `${name}.js decide count`).toHaveLength(1);
      const functionMatches = code.match(/\bfunction\b/g) ?? [];
      expect(functionMatches, `${name}.js function count`).toHaveLength(1);
    }
  });

  it('each fixture is plain JavaScript with no imports, exports, classes or banned words (X3)', () => {
    for (const name of FIXTURES) {
      const code = stripCommentsAndStrings(fixtureSource(name));
      const matches = code.match(BANNED_RE);
      expect(matches, `${name}.js banned words`).toBeNull();
      expect(code).not.toMatch(/\b(import|export|class)\b/);
    }
  });
});

function codeController(name: (typeof FIXTURES)[number]): Controller {
  return { kind: 'code', code: fixtureSource(name) };
}

function summaryOf(outcome: Awaited<ReturnType<NodeRolloutHost['evaluate']>>): RolloutSummary {
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.summary;
}

const warm = buildSplitRiverWarmStart(1);

describe('good fixture controller behavior through NodeRolloutHost (WP3 step 4)', () => {
  it('each good fixture runs 2,400 ticks from a fresh world with zero faults', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    for (const name of FIXTURES) {
      const outcome = await host.evaluate({
        snapshot: createWorld(splitRiverScenario, 1),
        controller: codeController(name),
        horizon: 2400,
      });
      expect(outcome.ok, `${name}.js`).toBe(true);
      if (outcome.ok) {
        expect(outcome.faults, `${name}.js faults`).toBe(0);
        expect(outcome.summary.exports, `${name}.js exports`).toBeGreaterThan(0);
      }
    }
    host.dispose();
  }, 20_000);

  it('each good fixture runs 2,400 ticks from the warm start with zero faults', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    for (const name of FIXTURES) {
      const outcome = await host.evaluate({
        snapshot: fork(warm),
        controller: codeController(name),
        horizon: 2400,
      });
      expect(outcome.ok, `${name}.js`).toBe(true);
      if (outcome.ok) {
        expect(outcome.faults, `${name}.js faults`).toBe(0);
        expect(outcome.summary.exports, `${name}.js exports`).toBeGreaterThan(0);
      }
    }
    host.dispose();
  }, 20_000);

  it('default.js matches the scenario-default policy controller', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const policy: Policy = {
      v: 1,
      name: 'scenario-default',
      base: defaultSettings(splitRiverScenario),
      rules: [],
    };
    const codeOutcome = await host.evaluate({
      snapshot: fork(warm),
      controller: codeController('default'),
      horizon: 1200,
    });
    const policyOutcome = await host.evaluate({
      snapshot: fork(warm),
      controller: { kind: 'policy', policy },
      horizon: 1200,
    });
    expect(codeOutcome).toEqual(policyOutcome);
    host.dispose();
  }, 20_000);

  it('congestion.js recovers exports on a central closure and uses the backup lane', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const closed = fork(warm);
    const command = applyCommand(splitRiverScenario, closed, {
      id: 'close-central',
      expectedRevision: closed.revision,
      cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
    });
    expect(command.ok).toBe(true);

    const defaultOutcome = await host.evaluate({
      snapshot: fork(closed),
      controller: codeController('default'),
      horizon: 1200,
    });
    const congestionOutcome = await host.evaluate({
      snapshot: fork(closed),
      controller: codeController('congestion'),
      horizon: 1200,
    });
    expect(defaultOutcome.ok).toBe(true);
    expect(congestionOutcome.ok).toBe(true);

    const defaultSummary = summaryOf(defaultOutcome);
    const congestionSummary = summaryOf(congestionOutcome);
    expect(congestionSummary.exports).toBeGreaterThan(defaultSummary.exports);
    const backupLane = congestionSummary.lanes.find((lane) => lane.id === 'bk')!;
    expect(backupLane.trips).toBeGreaterThan(0);
    expect(congestionSummary.minBatteryPct).toBeGreaterThan(0);
    host.dispose();
  }, 20_000);

  it('backup_guard.js keeps the battery above zero while an always-on policy drains it', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const guardOutcome = await host.evaluate({
      snapshot: fork(warm),
      controller: codeController('backup_guard'),
      horizon: 4800,
    });
    const alwaysOnPolicy: Policy = {
      v: 1,
      name: 'backup-always',
      base: {
        ...defaultSettings(splitRiverScenario),
        backup: { enabled: true, minBatteryPct: 0 },
      },
      rules: [],
    };
    const alwaysOnOutcome = await host.evaluate({
      snapshot: fork(warm),
      controller: { kind: 'policy', policy: alwaysOnPolicy },
      horizon: 4800,
    });

    const guardSummary = summaryOf(guardOutcome);
    const alwaysOnSummary = summaryOf(alwaysOnOutcome);
    expect(guardSummary.minBatteryPct).toBeGreaterThan(0);
    expect(alwaysOnSummary.minBatteryPct).toBe(0);
    expect(alwaysOnSummary.exports * 10).toBeLessThanOrEqual(guardSummary.exports * 9);
    host.dispose();
  }, 20_000);
});
