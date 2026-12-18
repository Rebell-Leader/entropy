import { existsSync } from 'node:fs';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Briefing } from '../src/contracts';
import { FixtureProvider } from './fixtures/provider';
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
    if (resolveProvider(env) === 'fixture') {
      const result = await fixtureProvider.propose(
        request.briefing as unknown as Briefing,
        request.n ?? 1,
        c.req.raw.signal,
      );
      return c.json(result);
    }
    if (scenarioFor(request.briefing.scenarioId) === null) {
      return c.json({ error: 'unknown_scenario' }, 400);
    }
    try {
      const result = await callLivePropose(env, request, c.req.raw.signal);
      return c.json(result);
    } catch {
      return c.json({ error: 'model_error' }, 502);
    }
  });

  if (existsSync(distDir)) {
    app.use('/*', serveStatic({ root: distDir }));
  }

  return app;
}
