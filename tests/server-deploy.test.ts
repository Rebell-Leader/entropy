import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createApp, isWorkerScriptPath } from '../server/app';

describe('deployment hardening (WP6 step 1)', () => {
  it('serves worker scripts with connect-src none and leaves other assets alone', async () => {
    expect(isWorkerScriptPath('/assets/WorkerSimHost.worker-abc123.js')).toBe(true);
    expect(isWorkerScriptPath('/assets/WorkerRolloutHost.worker-abc123.js')).toBe(true);
    expect(isWorkerScriptPath('/assets/Replay.worker-abc123.js')).toBe(true);
    expect(isWorkerScriptPath('/assets/index-abc123.js')).toBe(false);
    expect(isWorkerScriptPath('/api/health')).toBe(false);

    const app = createApp({ env: {}, distDir: 'server/fixtures' });
    const worker = await app.request('/assets/WorkerSimHost.worker-fixture.js');
    expect(worker.status).toBe(200);
    expect(worker.headers.get('content-security-policy')).toBe("connect-src 'none'");
    const normal = await app.request('/controllers/default.js');
    expect(normal.status).toBe(200);
    expect(normal.headers.get('content-security-policy')).toBeNull();
  });

  it('ships a single-process Docker deployment and Render blueprint without secrets', () => {
    const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
    expect(dockerfile).toContain('npm ci');
    expect(dockerfile).toContain('npm run build');
    expect(dockerfile).toContain('server/index.ts');
    expect(dockerfile).not.toMatch(/FIREWORKS_API_KEY\s*=/);
    const blueprint = readFileSync(new URL('../render.yaml', import.meta.url), 'utf8');
    expect(blueprint).toContain('runtime: docker');
    expect(blueprint).toContain('healthCheckPath: /api/health');
    expect(blueprint).toContain('PROVIDER_DEFAULT');
    expect(blueprint).toContain('value: live');
    expect(blueprint).toContain('DAILY_TOKEN_BUDGET');
    expect(blueprint).toContain('sync: false');
    expect(blueprint).not.toMatch(/FIREWORKS_API_KEY\s*:/);
    const ignore = readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8');
    expect(ignore).toContain('.env');
    expect(ignore).toContain('node_modules');
  });
});
