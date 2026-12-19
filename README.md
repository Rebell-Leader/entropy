# ENTROPY · Split River Works

A deterministic browser factory game. Break the factory with one click or a sentence, then watch a search loop write and test controller code, commit the best candidate, and show the dip and recovery on a live chart.

The simulation and rollouts run in the browser; the server holds no game state. Generated code is compiled only inside dedicated workers. Everything works with no API key set, using the fixture provider, and the UI labels fixture mode.

## Who it is for

Students and developers learning how cascading failures, redundancy and adaptive control behave.

## What you get in three minutes

Cause a failure, see which link was critical, read the control code that was written in response, and see what it was worth in shipments against the unchanged factory.

### Measured

- Time to first rewrite: across the two `master` suite runs, the median time to first rewrite over the six disruptions ranged from 1.95 s to 8.15 s (second run, 19 Dec 2026: 1.95–4.52 s).
- Recorded chaos rounds (`N` normal, `U` unchanged factory, `A` with rewrites): 43 / 25 / 31 (16:11 review), 43 / 18 / 26 (14:34 round), 43 / 20 / 24 (14:52 round).
- Limits: one scenario (Split River Works); the model + mutations arm is not shown to beat mutation-only search on final output; desktop browser with WebGL; the hosted demo has a daily token budget; generated code can only return settings.
- Reproduce the evaluation: `npm install`, copy `.env.example` to `.env` and set `FIREWORKS_API_KEY`, then run `PROVIDER_DEFAULT=live npm run exp -- --suite` (the suite forces live mode; `MODEL_RUNTIME=auto`, `REASONING_EFFORT=none` and `DAILY_TOKEN_BUDGET` are optional environment variables). One run takes about 4–5 minutes on this machine (six disruptions, three model runs each, plus equal-wall mutation runs) and writes `experiments/out/<timestamp>-suite.json` and `.md`; published copies are in `docs/results/`.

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

Live deployment: https://entropy-ten-pied.vercel.app (Vercel static client plus Node serverless function, live provider). The site does not spin down; the API function cold-starts on the first request.

`vercel.json` builds the client with Vite and bundles the API entry `server/vercel-entry.ts` into `api/[...path].js` via `npm run build:vercel`. The function serves `/api/health`, `/api/propose`, `/api/command`, `/api/transcribe`; static assets come from `dist/`.

1. `npx vercel link` and set `FIREWORKS_API_KEY` (secret), `PROVIDER_DEFAULT=live`, `MODEL_RUNTIME=auto`, `REASONING_EFFORT=none`, `DAILY_TOKEN_BUDGET=3191400`, and `TRUST_PROXY=1` in the Vercel project.
2. Set the corresponding spend cap in the Fireworks account as the hard backstop. The in-memory daily token budget is the app-level cap; on Vercel it is per function instance, so the account spend cap is the reliable limit.
3. Deploy with `npx vercel --prod`.
4. Verify the public HTTPS URL in a private window: no key is present on the client, `/api/health` reports the provider, and worker assets carry `Content-Security-Policy: connect-src 'none'`.

The repository also includes a single-process `Dockerfile` and a Render blueprint (`render.yaml`) for container hosting with one shared in-memory budget.

Local container check:

```bash
docker build -t entropy .
docker run --rm -p 3000:3000 -e PORT=3000 -e PROVIDER_DEFAULT=fixture entropy
```

## Text and voice commands

- `POST /api/command` accepts `{text, selectedEntity, validTargets}`, parses with Zod, retries a live model call once, and returns `{command}` or `{clarify, options}`. In fixture mode a deterministic parser handles the supported verbs. The left panel previews the command forecast before Confirm.
- `POST /api/transcribe` accepts webm/opus or wav audio up to 15 seconds and forwards it to the Fireworks Whisper endpoint when live mode and an API key are configured. The desktop push-to-talk UI is cut for this build because the audio upstream returned 503/403 in testing; the server path remains tested and ready. Audio is not stored.

## Measured results

Public demo: https://entropy-ten-pied.vercel.app (Vercel; static site plus serverless API).

Generality suite (`npm run exp -- --suite`, six disruptions, three model runs each; full details in `docs/decisions.md` and `experiments/out/`):

| Disruption | Default | congestion.js | Mutation-only (equal wall) | Model + mutations (3 runs) |
|---|---:|---:|---:|---|
| central bridge closed 600 | 45 | 54 | 51 (14.6s) | 54 / 54 / 55 |
| south bridge closed 600 | 56 | 57 | 59 (14.4s) | 58 / 58 / 58 |
| both bridges closed 300 | 50 | 53 | 55 (11.1s) | 54 / 52 / 55 |
| cut_power firm 50% for 1200 | 53 | 53 | 55 (18.8s) | 57 / 56 / 56 |
| slow_loaded_units factor 3 for 900 | 44 | 46 | 52 (8.1s) | 51 / 51 / 51 |
| slow_machine refinery factor 3 for 900 | 44 | 44 | 47 (14.5s) | 47 / 47 / 47 |

![Generality suite results on master](docs/results/suite.svg)

The table above is the first `master` run (18 Dec 2026); the chart uses the second `master` run (19 Dec 2026). Both `master` suite outputs and the unmerged WP10 experiment are published in `docs/results/`.

The model + mutations arm is the full loop (3 model calls and up to 8 mutations per generation); mutation-only is the same loop without model calls at equal wall time. Mutation-only search matched or beat the model arm in 4 of 6 disruptions at equal wall time. Mutation-only search and the model arm beat the default controller in every disruption; the hand-written controller ties it in two. The model arm's first commit landed in about 2–8 seconds with a readable diagnosis. The data supports parity on final output, not that the model is better than search.

Live proposal numbers (closure snapshot, horizon 2,400):

- First recorded live run: 20/20 proposals valid; exports min 47 / median 53 / max 54; median latency 3547 ms; median completion tokens 1773; mutation-only baseline best 51 in equal wall time.
- Tuned run with `reasoning_effort: none`: 19/20 proposals valid (95.0%); exports min 48 / median 53 / max 55; median latency 1214 ms, p90 1403 ms; median completion tokens 414.5; one rejection by the X5 smoke test; mutation-only baseline best 50 in equal wall time.
- Served models: `deepseek-v4p1-flash-1214-ultrafast` and `glm-5p3`.

## Credits and disclosure

Built with React, three.js, @react-three/fiber, @react-three/drei, @react-three/xr, zustand, Zod, Hono, @hono/node-server, OpenAI-compatible Fireworks endpoints, Vite, TypeScript, Vitest, fast-check and tsx. Library licences are listed in `docs/05-stack.md`.

Disclosure, as facts:

- Claude (Anthropic), outside Nexus, wrote: the planning documents in `docs/` (rules summary, analysis, architecture, domain model, stack, build plan, code-controller spec, provider setup), the work-package briefs in `build/`, the runner script `build/run.sh`, and the reviewer notes in `build/steer-log/` and the reviewer entries in `docs/decisions.md`.
- Claude reviewed each work package: read the code, re-ran `npm run check` and the experiment scripts in a second environment, opened the running page in a browser, and wrote the steering notes that the coding agent then implemented.
- All application code, tests, fixtures, prompts, scenario tuning and deployment configuration were written by open-weight models through OpenCode on Fireworks Nexus (`auto`), by the team's registered builders. `BUILD_LOG.md` lists every session.
- Runtime inference: controller generation and command parsing call Nexus Auto (`auto`).
- Review of 19 Dec 16:11 CET by Codex (GPT-6), outside Nexus, no code changes; the WP11 task list was written from it by Claude (reviewer), outside Nexus.
