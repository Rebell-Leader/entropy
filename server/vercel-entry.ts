import { getRequestListener } from '@hono/node-server';
import { createApp, type ServerEnv } from './app';

const env: ServerEnv = process.env;
const app = createApp({ env, serveStatic: false });

export default getRequestListener(app.fetch);
