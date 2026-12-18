/// <reference types="vite/client" />

const sources = import.meta.glob('../../server/fixtures/controllers/congestion.js', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export const congestionSource =
  sources['../../server/fixtures/controllers/congestion.js'] ??
  Object.values(sources)[0] ??
  'function decide(obs) { return {}; }';
