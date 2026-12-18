import { describe, expect, it } from 'vitest';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { requestCommand } from '../src/web/command-client';
import { describeCommand } from '../src/web/interventions';

describe('web text commands (WP6 step 2)', () => {
  it('posts text, selected entity and valid targets and validates the command response', async () => {
    const originalFetch = globalThis.fetch;
    const bodies: Record<string, unknown>[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      expect(String(input)).toBe('/api/command');
      return new Response(
        JSON.stringify({
          command: {
            kind: 'slow_loaded_units',
            factor: 2,
            durationTicks: 900,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;
    try {
      const result = await requestCommand(
        'make loaded robots half as fast for 90 seconds',
        { kind: 'crossing', id: 'bridge_central' },
        splitRiverScenario,
      );
      expect(result).toEqual({
        command: { kind: 'slow_loaded_units', factor: 2, durationTicks: 900 },
      });
      expect(bodies).toHaveLength(1);
      expect(bodies[0]!.text).toBe('make loaded robots half as fast for 90 seconds');
      expect(bodies[0]!.selectedEntity).toEqual({
        kind: 'crossing',
        id: 'bridge_central',
      });
      expect(bodies[0]!.validTargets).toEqual({
        crossings: ['bridge_central', 'bridge_south'],
        machines: splitRiverScenario.machines.map((machine) => machine.id),
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns clarify choices and rejects malformed server responses', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          clarify: 'Pick one',
          options: [{ kind: 'add_units', count: 2 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;
    try {
      expect(
        await requestCommand('nonsense', null, splitRiverScenario),
      ).toEqual({
        clarify: 'Pick one',
        options: [{ kind: 'add_units', count: 2 }],
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ command: { kind: 'nope' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    try {
      await expect(
        requestCommand('close bridge', null, splitRiverScenario),
      ).rejects.toThrow();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('describes commands for the preview box', () => {
    expect(
      describeCommand({ kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 }),
    ).toContain('Central bridge');
    expect(describeCommand({ kind: 'add_units', count: 2 })).toContain('2');
    expect(
      describeCommand({ kind: 'slow_machine', target: 'refinery', factor: 3, durationTicks: 900 }),
    ).toContain('Refinery');
    expect(buildSplitRiverWarmStart(1).tick).toBe(2400);
  });
});
