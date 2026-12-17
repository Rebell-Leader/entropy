/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import type { Decide, Obs, Physics } from '../src/contracts';
import { splitRiverScenario, buildSplitRiverWarmStart } from '../src/scenarios/split-river';
import { applyCommand, createWorld, fork, tick } from '../src/sim';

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

// Mirrors of the three fixture decide bodies for runtime verification before the
// WP3 worker host exists. The source files themselves are executed by
// NodeRolloutHost in WP3.
const defaultDecide: Decide = () => ({});

const congestionDecide: Decide = (obs: Obs) => {
  const central = obs.crossings.bridge_central;
  const south = obs.crossings.bridge_south;
  const centralBlocked = !central || !central.open || central.queue >= 2;
  const southBlocked = south !== undefined && south.queue >= 4;
  const batteryOk = obs.batteryPct > 45;

  return {
    lanes: [
      { lane: 'cu', weight: centralBlocked ? 4 : 7, minUnits: centralBlocked ? 0 : 1 },
      { lane: 'pl', weight: centralBlocked ? 10 : 6, minUnits: centralBlocked ? 2 : 0 },
      { lane: 'wi', weight: 8, minUnits: 1 },
      { lane: 'ge', weight: 6, minUnits: 0 },
      { lane: 'mo', weight: 9, minUnits: 1 },
      { lane: 'bk', weight: centralBlocked ? 8 : 0, minUnits: centralBlocked ? 1 : 0 },
    ],
    powerOrder: [
      'assembly',
      'mill',
      'refinery',
      'smelter',
      'mine_copper',
      'mine_iron',
      'mine_backup',
      'dock',
    ],
    backup: { enabled: centralBlocked && batteryOk, minBatteryPct: 55 },
    routing: centralBlocked ? 'least_congested' : 'shortest',
    avoid: southBlocked ? ['bridge_south'] : [],
  };
};

const backupGuardDecide: Decide = (obs: Obs) => {
  const batteryPct = obs.batteryPct;
  const backupEnabled = batteryPct > 60;
  return {
    backup: { enabled: backupEnabled, minBatteryPct: 55 },
  };
};

const physics: Physics = { aetherite: null };

describe('good fixture controller behavior (WP2 step 2)', () => {
  const cases: [string, Decide][] = [
    ['default', defaultDecide],
    ['congestion', congestionDecide],
    ['backup_guard', backupGuardDecide],
  ];

  for (const [name, decide] of cases) {
    it(`${name} runs 2,400 ticks from a fresh world with zero faults`, () => {
      const state = createWorld(splitRiverScenario, 1);
      for (let t = 0; t < 2400; t++) tick(splitRiverScenario, state, physics, decide);
      expect(state.tick).toBe(2400);
      expect(state.controllerFaults).toBe(0);
      expect(state.exports).toBeGreaterThan(0);
    });

    it(`${name} runs 2,400 ticks from the warm start with zero faults`, () => {
      const state = fork(buildSplitRiverWarmStart(1));
      const exportsBefore = state.exports;
      for (let t = 0; t < 2400; t++) tick(splitRiverScenario, state, physics, decide);
      expect(state.tick).toBe(4800);
      expect(state.controllerFaults).toBe(0);
      expect(state.exports).toBeGreaterThan(exportsBefore);
    });
  }

  it('default keeps the scenario defaults in force', () => {
    const state = createWorld(splitRiverScenario, 1);
    tick(splitRiverScenario, state, physics, defaultDecide);
    expect(state.controllerFaults).toBe(0);
    expect(state.settings).toEqual(createWorld(splitRiverScenario, 1).settings);
  });

  it('congestion reacts to a central bridge closure by enabling the backup mine and prioritizing plate', () => {
    const state = createWorld(splitRiverScenario, 1);
    const result = applyCommand(splitRiverScenario, state, {
      id: 'close-central',
      expectedRevision: state.revision,
      cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
    });
    expect(result.ok).toBe(true);
    for (let t = 0; t < 11; t++) tick(splitRiverScenario, state, physics, congestionDecide);
    expect(state.crossingOpen[0]).toBe(false);
    expect(state.controllerFaults).toBe(0);
    const backup = state.settings.backup;
    expect(backup.enabled).toBe(true);
    const plate = state.settings.lanes.find((l) => l.lane === 'pl')!;
    expect(plate.minUnits).toBeGreaterThan(0);
    expect(state.settings.routing).toBe('least_congested');
  });

  it('backup_guard keeps the battery above zero while an always-on backup mine empties it', () => {
    const guarded = fork(buildSplitRiverWarmStart(1));
    for (let t = 0; t < 2400; t++) tick(splitRiverScenario, guarded, physics, backupGuardDecide);
    expect(guarded.controllerFaults).toBe(0);
    expect(guarded.stats.minBattery).toBeGreaterThan(0);

    const alwaysOn: Decide = () => ({ backup: { enabled: true, minBatteryPct: 0 } });
    const drained = fork(buildSplitRiverWarmStart(1));
    for (let t = 0; t < 2400; t++) tick(splitRiverScenario, drained, physics, alwaysOn);
    expect(drained.stats.minBattery).toBe(0);
  });
});
