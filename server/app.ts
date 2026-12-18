import { existsSync } from 'node:fs';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Briefing } from '../src/contracts';
import { FixtureProvider } from './fixtures/provider';
import { createLimits } from './limits';
import {
  callLivePropose,
  MAX_BODY_BYTES,
  ProposeRequestSchema,
  scenarioFor,
} from './propose';

export type ProviderMode = 'fixture' | 'live';

export interface ServerEnv {
  FIREWORKS_API_KEY?: string;
  MODEL_RUNTIME?: string;
  DAILY_TOKEN_BUDGET?: string;
  PROVIDER_DEFAULT?: string;
  PORT?: string;
}

export interface CreateAppOptions {
  env?: ServerEnv;
  distDir?: string;
  now?: () => number;
}

function parseDailyBudget(value: string | undefined): number {
  if (value === undefined) return 100_000;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 100_000;
}

function clientIp(c: { req: { header(name: string): string | undefined } }): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded !== undefined && forwarded.trim().length > 0) {
    return forwarded.split(',')[0]!.trim();
  }
  const realIp = c.req.header('x-real-ip');
  if (realIp !== undefined && realIp.trim().length > 0) return realIp.trim();
  return 'local';
}

export function resolveProvider(env: ServerEnv): ProviderMode {
  const key = (env.FIREWORKS_API_KEY ?? '').trim();
  const configured = (env.PROVIDER_DEFAULT ?? 'fixture').trim().toLowerCase();
  if (configured === 'fixture' || key.length === 0) return 'fixture';
  return 'live';
}

export function createApp(options: CreateAppOptions = {}): Hono {
  const env = options.env ?? {};
  const distDir = options.distDir ?? './dist';
  const now = options.now ?? (() => Date.now());
  const limits = createLimits({ dailyTokenBudget: parseDailyBudget(env.DAILY_TOKEN_BUDGET) });
  const app = new Hono();
  const fixtureProvider = new FixtureProvider();

  app.get('/api/health', (c) => c.json({ ok: true, provider: resolveProvider(env) }));

  app.post('/api/propose', async (c) => {
    const raw = await c.req.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return c.json({ error: 'body_too_large' }, 413);
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }
    const parsed = ProposeRequestSchema.safeParse(json);
    if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
    const request = parsed.data;
    const briefing = request.briefing as unknown as Briefing;
    const n = request.n ?? 1;
    const signal = c.req.raw.signal;

    if (!limits.allowRequest(clientIp(c), now())) {
      const result = await fixtureProvider.propose(briefing, n, signal);
      return c.json({ ...result, fallback: 'rate_limit' });
    }

    if (resolveProvider(env) === 'fixture') {
      const result = await fixtureProvider.propose(briefing, n, signal);
      return c.json({ ...result, fallback: null });
    }
    if (scenarioFor(request.briefing.scenarioId) === null) {
      return c.json({ error: 'unknown_scenario' }, 400);
    }
    if (!limits.canSpend(now())) {
      const result = await fixtureProvider.propose(briefing, n, signal);
      return c.json({ ...result, fallback: 'budget' });
    }
    try {
      const result = await callLivePropose(env, request, signal);
      limits.recordTokens(result.usage.prompt + result.usage.completion, now());
      return c.json({ ...result, fallback: null });
    } catch {
      return c.json({ error: 'model_error' }, 502);
    }
  });

  if (existsSync(distDir)) {
    app.use('/*', serveStatic({ root: distDir }));
  }

  return app;
}
