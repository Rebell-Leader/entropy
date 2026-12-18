# ENTROPY · Split River Works

A deterministic browser factory game. Break the factory with one click or a sentence, then watch a search loop write and test controller code, commit the best candidate, and show the dip and recovery on a live chart.

The simulation and rollouts run in the browser; the server holds no game state. Generated code is compiled only inside dedicated workers. Everything works with no API key set, using the fixture provider, and the UI labels fixture mode.

## Run

```bash
npm install
npm run dev      # web client at http://localhost:5173
npm run server   # API server at http://localhost:3000
```

Other scripts: `npm run check`, `npm run build`, `npm run demo:headless`, `npm run bench:sim`, `npm run calibrate`, `npm run probe`, `npm run exp -- --suite`.

## Configuration

Copy `.env.example` to `.env`. The API key is read only by the server from its environment; it is never sent to the browser, logged, or committed.

- `FIREWORKS_API_KEY` — server-side runtime key. Empty means fixture mode.
- `PROVIDER_DEFAULT` — `fixture` (default) or `live`.
- `MODEL_RUNTIME` — `auto` by default.
- `REASONING_EFFORT` — `none` by default.
- `DAILY_TOKEN_BUDGET` — in-memory server spend cap; default `3191400` tokens.
- `PORT` — server port (default `3000`).

## Architecture sketch

- `src/sim`, `src/scenarios`, `src/search` — pure deterministic simulation, Split River Works, rollouts, mutation and search loop.
- `src/hosts` — live and rollout hosts; code controllers are compiled only in workers (`src/hosts/compile.ts`).
- `src/web` — React/R3F client, scene, HUD, candidate tray, live chart, run log/replay, text and voice command UI.
- `server` — Hono app serving `dist/` plus `/api/health`, `/api/propose`, `/api/command`, `/api/transcribe`; rate limits and daily token budget in memory.
- `experiments` — Node benchmarks and the generality suite (`npm run exp -- --suite`).

Worker scripts in production are served with `Content-Security-Policy: connect-src 'none'`.

## Deploy

Live deployment: https://entropy-oxj9.onrender.com (single Render web service, live provider).

The repository includes a single-process `Dockerfile` and a Render blueprint (`render.yaml`).

1. Create a Render Blueprint/Web Service from this repository (Docker runtime, health check `/api/health`).
2. Set the secret `FIREWORKS_API_KEY` in Render; the blueprint sets `PROVIDER_DEFAULT=live`, `MODEL_RUNTIME=auto`, `REASONING_EFFORT=none`, `DAILY_TOKEN_BUDGET=3191400`, and `TRUST_PROXY=1`.
3. Set the corresponding spend cap in the Fireworks account as the hard backstop. The in-memory daily token budget is the app-level cap.
4. Verify the public HTTPS URL in a private window: no key is present on the client, `/api/health` reports the provider, and worker assets carry `Content-Security-Policy: connect-src 'none'`.

Local container check:

```bash
docker build -t entropy .
docker run --rm -p 3000:3000 -e PORT=3000 -e PROVIDER_DEFAULT=fixture entropy
```

## Text and voice commands

- `POST /api/command` accepts `{text, selectedEntity, validTargets}`, parses with Zod, retries a live model call once, and returns `{command}` or `{clarify, options}`. In fixture mode a deterministic parser handles the supported verbs. The left panel previews the command forecast before Confirm.
- `POST /api/transcribe` accepts webm/opus or wav audio up to 15 seconds and forwards it to the Fireworks Whisper endpoint when live mode and an API key are configured. The desktop push-to-talk UI is cut for this build because the audio upstream returned 503/403 in testing; the server path remains tested and ready. Audio is not stored.

## Measured results

The generality suite (`npm run exp -- --suite`, six disruptions, three model runs each) is recorded in `docs/decisions.md` with JSON/Markdown outputs in `experiments/out/`. All arms beat the default controller in every disruption; mutation-only search matched or beat the model arm in four of six disruptions at equal wall time, and the model arm led in two. The model arm's first commit landed in about 2–8 seconds with a readable diagnosis. The data supports parity on final output, not that the model is better than search.

## Credits and disclosure

Built with React, three.js, @react-three/fiber, @react-three/drei, @react-three/xr, zustand, Zod, Hono, @hono/node-server, OpenAI-compatible Fireworks endpoints, Vite, TypeScript, Vitest, fast-check and tsx. Library licences are listed in `docs/05-stack.md`.

The planning documents in `docs/` were drafted with Claude (Anthropic) outside Nexus. No application code was produced that way. Application code was written through OpenCode on Nexus; runtime controller generation uses Nexus Auto (`auto`). Prior work and generated components are disclosed here as required by the event waiver.
