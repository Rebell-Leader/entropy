import { describe, expect, it } from 'vitest';
import type { Briefing, Policy } from '../src/contracts';
import { buildSystemPrompt, buildUserPrompt, VARIANT_LINES } from '../server/prompt';
import { splitRiverScenario } from '../src/scenarios/split-river';
import { defaultSettings } from '../src/sim';

const defaultPolicy: Policy = {
  v: 1,
  name: 'default',
  base: defaultSettings(splitRiverScenario),
  rules: [],
};

const briefing: Briefing = {
  scenarioId: 'split-river',
  tick: 2402,
  horizonTicks: 2400,
  activeEffects: [
    { kind: 'close_crossing', target: 'bridge_central', remainingTicks: 599 },
  ],
  sensors: {
    battery_pct: 33,
    is_day: 1,
    idle_units: 2,
    'open.bridge_central': 0,
    'queue.bridge_south': 3,
  },
  referenceExports: 45,
  incumbent: {
    controller: { kind: 'policy', policy: defaultPolicy },
    rollout: {
      exports: 45,
      exportsByWindow: [2, 3],
      minBatteryPct: 33,
      stalledUnitTicks: 12,
      energyPerExport: 4.5,
      machines: [],
      lanes: [],
      crossings: [],
      finalHash: '0c04a66a',
    },
  },
  best: null,
  rejected: [
    { name: 'g1-model-0-0', reason: 'banned word: fetch' },
    { name: 'g1-model-1-0', reason: 'determinism: final hashes differ' },
  ],
};

describe('prompt builder (WP4 step 3)', () => {
  it('builds a byte-identical system message for one scenario', () => {
    const first = buildSystemPrompt(splitRiverScenario);
    const second = buildSystemPrompt(splitRiverScenario);
    expect(first).toBe(second);
    expect(first).toContain('1. Return one plain JS top-level function decide(obs) { ... }');
    expect(first).toContain('15. Keep reasoning brief; return the fenced js block. No block is rejected as no_code.');
    expect(first).toContain('| mine_iron | mine | mine_iron | 40 | - -> 2 iron_ore | 2 | 12 | 7 | yes |');
    expect(first).toContain('| cu | copper_ore | mine_copper -> refinery | 102 |');
    expect(first).toContain('type Obs = {');
    expect(first).toContain('type Settings = {');
    expect(first).toContain('Banned words');
    expect(first).toContain('Example controller: default.js');
    expect(first).toContain('Example controller: congestion.js');
    expect(first).toContain('Example controller: backup_guard.js');
    expect(first).toContain('Example controller with assign: dispatch_example.js');
    expect(first).toContain('function assign(unit, options, obs)');
    expect(first).toContain('type AssignOption = {');
    expect(first).toContain('function decide(obs)');
  });

  it('snapshots the system prompt', () => {
    expect(buildSystemPrompt(splitRiverScenario)).toMatchSnapshot();
  });

  it('builds the user message from Briefing, parent source, rejections and variant line', () => {
    const prompt = buildUserPrompt({
      briefing,
      parentSource: 'function decide(obs) {\n  return {};\n}',
      variant: 2,
    });
    expect(prompt).toContain('Briefing:\n' + JSON.stringify(briefing));
    expect(prompt).toContain('Parent controller source:\n```js\nfunction decide(obs)');
    expect(prompt).toContain('- g1-model-0-0: banned word: fetch');
    expect(prompt).toContain('- g1-model-1-0: determinism: final hashes differ');
    expect(prompt.endsWith(VARIANT_LINES[1])).toBe(true);
    expect(VARIANT_LINES).toEqual([
      'Improve the parent for the current disruption.',
      'Fix the single worst bottleneck in the diagnostics.',
      'Try a different approach from the parent; write an assign function as well.',
    ]);
    for (const variant of [1, 2, 3] as const) {
      const built = buildUserPrompt({ briefing, parentSource: null, variant });
      expect(built.endsWith(VARIANT_LINES[variant - 1]!)).toBe(true);
      expect(built).toContain('(no parent controller yet)');
    }
  });

  it('snapshots the user prompt', () => {
    expect(
      buildUserPrompt({
        briefing,
        parentSource: 'function decide(obs) {\n  return {};\n}',
        variant: 2,
      }),
    ).toMatchSnapshot();
  });
});
