import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createApp, resolveProvider } from '../server/app';

describe('server (WP4 step 1)', () => {
  it('resolves fixture when no key is present or PROVIDER_DEFAULT is fixture', () => {
    expect(resolveProvider({})).toBe('fixture');
    expect(resolveProvider({ FIREWORKS_API_KEY: 'x' })).toBe('fixture');
    expect(resolveProvider({ FIREWORKS_API_KEY: 'x', PROVIDER_DEFAULT: 'fixture' })).toBe('fixture');
    expect(resolveProvider({ PROVIDER_DEFAULT: 'live' })).toBe('fixture');
    expect(resolveProvider({ FIREWORKS_API_KEY: 'x', PROVIDER_DEFAULT: 'live' })).toBe('live');
  });

  it('starts with no key and reports fixture from GET /api/health', async () => {
    const app = createApp({ env: {} });
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, provider: 'fixture' });
  });

  it('reports live from /api/health only when a key and live default are configured', async () => {
    const app = createApp({
      env: { FIREWORKS_API_KEY: 'not-a-real-key', PROVIDER_DEFAULT: 'live' },
    });
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, provider: 'live' });
  });

  it('serves static files from the configured dist directory', async () => {
    const app = createApp({ env: {}, distDir: 'server/fixtures' });
    const response = await app.request('/controllers/default.js');
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('function decide(obs)');
  });

  it('can disable static serving for serverless adapters', async () => {
    const app = createApp({ env: {}, distDir: 'server/fixtures', serveStatic: false });
    expect((await app.request('/api/health')).status).toBe(200);
    expect((await app.request('/controllers/default.js')).status).toBe(404);
  });

  it('ships .env.example with the required runtime keys and no secret value', () => {
    const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
    expect(example).toMatch(/^FIREWORKS_API_KEY=\s*$/m);
    expect(example).toMatch(/^MODEL_RUNTIME=auto$/m);
    expect(example).toMatch(/^DAILY_TOKEN_BUDGET=\d+$/m);
    expect(example).toMatch(/^PROVIDER_DEFAULT=fixture$/m);
  });
});
