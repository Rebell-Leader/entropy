import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import {
  CommandRequestSchema,
  callLiveCommand,
  parseFixtureCommand,
  type CommandRequest,
} from '../server/command';
import { PlayerCommandSchema } from '../src/contracts';

const baseRequest: CommandRequest = {
  text: 'close the central bridge for a minute',
  selectedEntity: { kind: 'crossing', id: 'bridge_central' },
  validTargets: {
    crossings: ['bridge_central', 'bridge_south'],
    machines: [
      'mine_iron',
      'smelter',
      'mine_copper',
      'refinery',
      'mill',
      'assembly',
      'dock',
      'mine_backup',
    ],
  },
};

async function postCommand(body: unknown): Promise<Response> {
  const app = createApp({ env: {} });
  return await app.request('/api/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/command (WP6 step 2)', () => {
  it('parses the two acceptance phrases in fixture mode', async () => {
    const first = await postCommand(baseRequest);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      command: {
        kind: 'close_crossing',
        target: 'bridge_central',
        durationTicks: 600,
      },
    });

    const second = await postCommand({
      ...baseRequest,
      text: 'make loaded robots half as fast for 90 seconds',
      selectedEntity: { kind: 'machine', id: 'refinery' },
    });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({
      command: {
        kind: 'slow_loaded_units',
        factor: 2,
        durationTicks: 900,
      },
    });
  });

  it('returns clarify choices for nonsense and validates options', async () => {
    const response = await postCommand({
      ...baseRequest,
      text: 'make it rain please',
    });
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      clarify?: string;
      options?: unknown[];
      command?: unknown;
    };
    expect(json.command).toBeUndefined();
    expect(typeof json.clarify).toBe('string');
    expect(Array.isArray(json.options)).toBe(true);
    expect(json.options!.length).toBeGreaterThan(0);
    for (const option of json.options!) {
      expect(PlayerCommandSchema.safeParse(option).success).toBe(true);
    }
  });

  it('handles other command verbs and rejects invalid targets with clarify', () => {
    expect(
      parseFixtureCommand({
        ...baseRequest,
        text: 'slow the refinery by factor 3 for 90 seconds',
      }),
    ).toEqual({
      command: { kind: 'slow_machine', target: 'refinery', factor: 3, durationTicks: 900 },
    });
    expect(
      parseFixtureCommand({
        ...baseRequest,
        text: 'cut firm power by 50 percent for 2 minutes',
      }),
    ).toEqual({
      command: { kind: 'cut_power', source: 'firm', pct: 50, durationTicks: 1200 },
    });
    expect(
      parseFixtureCommand({
        ...baseRequest,
        text: 'add 2 haulers',
      }),
    ).toEqual({ command: { kind: 'add_units', count: 2 } });
    const invalid = parseFixtureCommand({
      ...baseRequest,
      text: 'close the east bridge for a minute',
    });
    expect('clarify' in invalid).toBe(true);
  });

  it('rejects invalid bodies and oversized bodies', async () => {
    expect((await postCommand({ text: 'x', validTargets: { crossings: [], machines: [] } })).status).toBe(
      400,
    );
    expect((await postCommand({ text: '', validTargets: baseRequest.validTargets })).status).toBe(400);
    expect((await postCommand('{not json')).status).toBe(400);
    expect(
      (
        await postCommand({
          ...baseRequest,
          text: 'x'.repeat(17 * 1024),
        })
      ).status,
    ).toBe(413);
  });

  it('retries a live model response once after invalid JSON and parses the retry', async () => {
    expect(CommandRequestSchema.safeParse(baseRequest).success).toBe(true);
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      const content =
        calls === 1
          ? 'not json'
          : JSON.stringify({
              command: {
                kind: 'close_crossing',
                target: 'bridge_central',
                durationTicks: 600,
              },
            });
      return new Response(
        JSON.stringify({
          model: 'test-model',
          choices: [{ message: { content } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;
    try {
      const result = await callLiveCommand(
        { FIREWORKS_API_KEY: 'test-key' },
        baseRequest,
        new AbortController().signal,
      );
      expect(calls).toBe(2);
      expect(result.response).toEqual({
        command: {
          kind: 'close_crossing',
          target: 'bridge_central',
          durationTicks: 600,
        },
      });
      expect(result.usage).toEqual({ prompt: 20, completion: 10 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns clarify choices when live responses stay invalid after one retry', async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          model: 'test-model',
          choices: [{ message: { content: '{"command":{"kind":"close_crossing","target":"nowhere","durationTicks":600}}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;
    try {
      const result = await callLiveCommand(
        { FIREWORKS_API_KEY: 'test-key' },
        baseRequest,
        new AbortController().signal,
      );
      expect(calls).toBe(2);
      expect('clarify' in result.response).toBe(true);
      if ('clarify' in result.response) {
        expect(result.response.options.length).toBeGreaterThan(0);
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
