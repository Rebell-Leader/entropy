import { describe, expect, it } from 'vitest';
import type { Briefing } from '../src/contracts';
import { stripComments } from '../src/search';
import { FixtureProvider } from '../server/fixtures/provider';

const briefing: Briefing = {
  scenarioId: 'split-river',
  tick: 2402,
  horizonTicks: 2400,
  activeEffects: [
    { kind: 'close_crossing', target: 'bridge_central', remainingTicks: 599 },
  ],
  sensors: {},
  referenceExports: 45,
  incumbent: {
    controller: { kind: 'policy', policy: { v: 1, name: 'default', base: {
      lanes: [],
      powerOrder: [],
      backup: { enabled: false, minBatteryPct: 0 },
      routing: 'shortest',
      avoid: [],
    }, rules: [] } },
    rollout: {
      exports: 45,
      exportsByWindow: [],
      minBatteryPct: 50,
      stalledUnitTicks: 0,
      energyPerExport: 1,
      machines: [],
      lanes: [],
      crossings: [],
      finalHash: '00000000',
    },
  },
  best: null,
  rejected: [],
};

describe('FixtureProvider proposals (WP3 review item C)', () => {
  it('returns the three distinct closure proposals in deterministic order across parallel calls', async () => {
    const provider = new FixtureProvider({ delayMs: 0 });
    const signal = new AbortController().signal;
    const [first, second, third] = await Promise.all([
      provider.propose(briefing, 1, signal),
      provider.propose(briefing, 1, signal),
      provider.propose(briefing, 1, signal),
    ]);
    const codes = [first, second, third].map((result) => result.proposals[0]!.code);
    expect(codes[0]).toContain('backup-first');
    expect(codes[1]).toContain('south-meter');
    expect(codes[2]).toContain('night-power');
    const stripped = codes.map((code) => stripComments(code));
    expect(new Set(stripped).size).toBe(3);
    for (const result of [first, second, third]) {
      const proposal = result.proposals[0]!;
      expect(proposal.diagnosis.length).toBeGreaterThan(0);
      expect(proposal.expect.length).toBeGreaterThan(0);
      expect(proposal.code).not.toContain('`');
    }
    expect(first.provider).toBe('fixture');
    expect(first.model).toBe('fixture');
  });

  it('returns all three proposals in one call when n is 3', async () => {
    const provider = new FixtureProvider({ delayMs: 0 });
    const result = await provider.propose(briefing, 3, new AbortController().signal);
    expect(result.proposals).toHaveLength(3);
    expect(result.proposals.map((proposal) => proposal.code)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('backup-first'),
        expect.stringContaining('south-meter'),
        expect.stringContaining('night-power'),
      ]),
    );
  });
});
