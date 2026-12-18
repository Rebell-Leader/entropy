import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { createApp, resolveProvider, type ServerEnv } from './app';

function loadDotEnv(): void {
  if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  }
}

function parsePort(value: string | undefined): number {
  const parsed = value === undefined ? 3000 : Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : 3000;
}

loadDotEnv();

const env: ServerEnv = process.env;
const app = createApp({ env });
const port = parsePort(env.PORT);
const provider = resolveProvider(env);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(
    `ENTROPY server listening on http://localhost:${info.port} (provider=${provider})`,
  );
});
