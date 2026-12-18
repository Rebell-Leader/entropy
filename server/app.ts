import { existsSync } from 'node:fs';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';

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

  app.get('/api/health', (c) => c.json({ ok: true, provider: resolveProvider(env) }));

  if (existsSync(distDir)) {
    app.use('/*', serveStatic({ root: distDir }));
  }

  return app;
}
