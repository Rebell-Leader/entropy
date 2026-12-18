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

  it('ships a Vercel serverless API adapter and static build config without secrets', () => {
    const handler = readFileSync(new URL('../server/vercel-entry.ts', import.meta.url), 'utf8');
    expect(handler).toContain('getRequestListener');
    expect(handler).toContain('serveStatic: false');
    expect(handler).not.toMatch(/FIREWORKS_API_KEY\s*=/);

    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['build:vercel']).toContain('vite build --ssr server/vercel-entry.ts');
    expect(pkg.scripts['build:vercel']).toContain("api/[...path].js");

    const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
      buildCommand: string;
      outputDirectory: string;
      functions: Record<string, { maxDuration: number; includeFiles: string }>;
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    expect(config.buildCommand).toBe('npm run build:vercel');
    expect(config.outputDirectory).toBe('dist');
    expect(config.functions['api/[...path].js']?.maxDuration).toBe(60);
    expect(config.functions['api/[...path].js']?.includeFiles).toBe('server/fixtures/**');
    const csp = config.headers.find((entry) => entry.source === '/assets/(.*)');
    expect(csp?.headers).toContainEqual({
      key: 'Content-Security-Policy',
      value: "connect-src 'none'",
    });
    expect(JSON.stringify(config)).not.toMatch(/FIREWORKS_API_KEY/);
    const ignore = readFileSync(new URL('../.vercelignore', import.meta.url), 'utf8');
    expect(ignore).toContain('.env');
    expect(ignore).toContain('node_modules');
    expect(ignore).not.toContain('api/*.js');
  });
});
