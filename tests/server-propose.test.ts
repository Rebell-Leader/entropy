import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';

const briefing = {
  scenarioId: 'split-river',
  tick: 2402,
  horizonTicks: 2400,
  activeEffects: [],
  sensors: { battery_pct: 33 },
  referenceExports: 45,
  incumbent: { controller: { kind: 'policy' }, rollout: {} },
  best: null,
  rejected: [],
};

async function post(body: unknown): Promise<Response> {
  const app = createApp({ env: {} });
  return await app.request('/api/propose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/propose (WP4 step 4)', () => {
  it('answers from fixture proposals when no key is set', async () => {
    const response = await post({ briefing, n: 2 });
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      proposals: { code: string; diagnosis: string; expect: string }[];
      provider: string;
      model: string;
    };
    expect(json.provider).toBe('fixture');
    expect(json.model).toBe('fixture');
    expect(json.proposals).toHaveLength(2);
    expect(json.proposals[0]!.code).toContain('backup-first');
    expect(json.proposals[1]!.code).toContain('south-meter');
    expect(json.proposals[0]!.diagnosis.length).toBeGreaterThan(0);
    expect(json.proposals[0]!.expect.length).toBeGreaterThan(0);
  });

  it('rejects invalid bodies, n > 3, invalid JSON and bodies over 16 KB', async () => {
    expect((await post({ briefing, n: 4 })).status).toBe(400);
    expect((await post({ briefing, n: 0 })).status).toBe(400);
    expect((await post({ n: 1 })).status).toBe(400);
    expect((await post('{not json')).status).toBe(400);
    const huge = JSON.stringify({ briefing, padding: 'x'.repeat(20 * 1024) });
    expect((await post(huge)).status).toBe(413);
  });
});
