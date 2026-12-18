import { describe, expect, it } from 'vitest';
import type { Briefing } from '../src/contracts';
import { HttpProvider } from '../src/hosts';

const baseBriefing: Briefing = {
  scenarioId: 'split-river',
  tick: 2402,
  horizonTicks: 2400,
  activeEffects: [],
  sensors: { battery_pct: 33 },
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
      minBatteryPct: 33,
      stalledUnitTicks: 0,
      energyPerExport: 1,
      machines: [],
      lanes: [],
      crossings: [],
      finalHash: '00000000',
    },
  },
  best: {
    controller: { kind: 'code', code: 'function decide(obs) { return {}; }' },
    rollout: {
      exports: 45,
      exportsByWindow: [],
      minBatteryPct: 33,
      stalledUnitTicks: 0,
      energyPerExport: 1,
      machines: [],
      lanes: [],
      crossings: [],
      finalHash: '00000000',
    },
  },
  rejected: [],
};

describe('HttpProvider (WP4 step 6)', () => {
  it('posts Briefing, derived parent source, rotating variant and n', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      expect(String(input)).toBe('http://example.test/api/propose');
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          proposals: [{ code: 'function decide(obs) { return {}; }', diagnosis: 'd', expect: 'e' }],
          provider: 'live',
          model: 'test-model',
          ttftMs: 10,
          latencyMs: 20,
          usage: { prompt: 5, cached: 0, completion: 7 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    const provider = new HttpProvider({
      baseUrl: 'http://example.test/',
      fetchImpl: fakeFetch,
      id: 'http',
    });
    const signal = new AbortController().signal;
    await Promise.all([
      provider.propose(baseBriefing, 1, signal),
      provider.propose(baseBriefing, 1, signal),
      provider.propose(baseBriefing, 1, signal),
    ]);
    expect(provider.id).toBe('http');
    expect(bodies.map((body) => body.variant)).toEqual([1, 2, 3]);
    expect(bodies[0]!.n).toBe(1);
    expect(bodies[0]!.parentSource).toBe('function decide(obs) { return {}; }');
    expect((bodies[0]!.briefing as { scenarioId: string }).scenarioId).toBe('split-river');
  });

  it('calls the global fetch without binding it as a method', async () => {
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = function guardedFetch(
      this: unknown,
      input: RequestInfo | URL,
    ): Promise<Response> {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError('Illegal invocation');
      }
      calls.push(String(input));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            proposals: [],
            provider: 'fixture',
            model: 'fixture',
            ttftMs: 0,
            latencyMs: 0,
            usage: { prompt: 0, cached: 0, completion: 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    } as typeof fetch;
    try {
      const provider = new HttpProvider({ baseUrl: 'http://example.test', id: 'http' });
      await provider.propose(baseBriefing, 1, new AbortController().signal);
      expect(calls).toEqual(['http://example.test/api/propose']);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('throws on a non-OK HTTP response', async () => {
    const provider = new HttpProvider({
      baseUrl: 'http://example.test',
      fetchImpl: async () => new Response('nope', { status: 502 }),
    });
    await expect(
      provider.propose(baseBriefing, 1, new AbortController().signal),
    ).rejects.toThrow('502');
  });
});
