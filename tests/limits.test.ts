import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { createLimits } from '../server/limits';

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

function post(app: ReturnType<typeof createApp>, ip: string): Promise<Response> {
  return Promise.resolve(
    app.request('/api/propose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ briefing, n: 1 }),
    }),
  );
}

describe('server limits (WP4 step 5)', () => {
  it('enforces the sliding per-IP window and resets it after five minutes', () => {
    const limits = createLimits({ dailyTokenBudget: 1000 });
    const start = 1_000_000;
    for (let i = 0; i < 30; i++) {
      expect(limits.allowRequest('1.1.1.1', start + i)).toBe(true);
    }
    expect(limits.allowRequest('1.1.1.1', start + 30)).toBe(false);
    expect(limits.allowRequest('2.2.2.2', start + 30)).toBe(true);
    expect(limits.allowRequest('1.1.1.1', start + 5 * 60 * 1000)).toBe(true);
  });

  it('tracks daily token spend and resets on the next UTC day', () => {
    const limits = createLimits({ dailyTokenBudget: 100 });
    const day = Date.UTC(2026, 11, 18, 10, 0, 0);
    expect(limits.canSpend(day)).toBe(true);
    limits.recordTokens(100, day);
    expect(limits.canSpend(day)).toBe(false);
    expect(limits.canSpend(day + 24 * 60 * 60 * 1000)).toBe(true);
  });

  it('falls back to fixture with a rate_limit flag after 30 calls per IP when TRUST_PROXY=1', async () => {
    const now = 2_000_000;
    const app = createApp({ env: { TRUST_PROXY: '1' }, now: () => now });
    for (let i = 0; i < 30; i++) {
      const response = await post(app, '3.3.3.3');
      expect(response.status).toBe(200);
      const json = (await response.json()) as { provider: string; fallback: string | null };
      expect(json.provider).toBe('fixture');
      expect(json.fallback).toBeNull();
    }
    const limited = await post(app, '3.3.3.3');
    expect(limited.status).toBe(200);
    const limitedJson = (await limited.json()) as {
      provider: string;
      fallback: string | null;
      proposals: unknown[];
    };
    expect(limitedJson.provider).toBe('fixture');
    expect(limitedJson.fallback).toBe('rate_limit');
    expect(limitedJson.proposals).toHaveLength(1);

    const otherIp = await post(app, '4.4.4.4');
    const otherJson = (await otherIp.json()) as { fallback: string | null };
    expect(otherJson.fallback).toBeNull();
  });

  it('ignores x-forwarded-for unless TRUST_PROXY=1', async () => {
    const app = createApp({ env: {}, now: () => 3_000_000 });
    for (let i = 0; i < 30; i++) {
      expect((await post(app, '6.6.6.6')).status).toBe(200);
    }
    const spoofed = await post(app, '7.7.7.7');
    const json = (await spoofed.json()) as { fallback: string | null };
    expect(json.fallback).toBe('rate_limit');
  });

  it('falls back to fixture with a budget flag when the daily budget is gone, without leaking the key', async () => {
    const app = createApp({
      env: {
        FIREWORKS_API_KEY: 'secret-test-value-not-real',
        PROVIDER_DEFAULT: 'live',
        DAILY_TOKEN_BUDGET: '0',
      },
      now: () => Date.UTC(2026, 11, 18, 10, 0, 0),
    });
    const response = await post(app, '5.5.5.5');
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain('secret-test-value-not-real');
    const json = JSON.parse(text) as { provider: string; fallback: string | null };
    expect(json.provider).toBe('fixture');
    expect(json.fallback).toBe('budget');
  });
});
