# Architecture

> Updated for option A (`08-code-controllers.md`). Superseded here: in §1 the live world and rollouts run in Web Workers, not on the main thread; §3 last bullet; §5 "Request shape" and the `/api/propose` row (the model returns JavaScript, model id `auto`); arms A/B in §9 (now S mutations, M model, H both). Everything else stands.

Types referenced here are defined in `04-domain-model.md`.

## 1. Runtime topology

```
Browser (desktop or Quest)                         Server (one Node process)
┌───────────────────────────────────────────┐      ┌──────────────────────────┐
│ live world  ── tick() 10/s ──► renderer   │      │ POST /api/propose        │
│     │ snapshot                            │ HTTPS│ POST /api/command        │──► Fireworks chat API
│     ▼                                     │◄────►│ POST /api/transcribe     │──► Fireworks audio API
│ search loop ── rollouts (same tick())     │      │ GET  /api/health         │
│     │ commit policy                       │      │ rate limit, budget cap   │
│ run log (commands, commits, checksums)    │      │ serves the static build  │
└───────────────────────────────────────────┘      └──────────────────────────┘
```

- The browser owns all game state. The server holds no game state and never sees a secret from the client.
- The API key exists only in the server environment.
- Prompts are built on the server from a validated `Briefing`. The client cannot send free prompts to our key.
- The same `sim` and `search` code runs under Node for tests and experiments.

## 2. Modules

Single package. Arrows show allowed imports. A test fails the build if `sim` imports anything else, or if `sim`/`search` touch `window`, `document`, `Date`, `Math.random` or `performance`.

| Folder | Responsibility | May import |
|---|---|---|
| `src/contracts` | Zod schemas and TypeScript types for everything that crosses a boundary: Policy, Command, Briefing, Proposal, API bodies, log records | zod |
| `src/sim` | Pure deterministic simulation: `createWorld`, `tick`, `applyCommand`, `fork`, `hash`, `observe`, dispatcher, router | contracts |
| `src/scenarios` | Split River Works as data (`Scenario`), warm-start builder | contracts, sim |
| `src/search` | Rollout, scoring, validation of policies, heuristics, mutation, generation loop, `Provider` interface | contracts, sim |
| `src/web` | React app, R3F scene, HUD, futures tray, XR, voice capture, run log, API client | all of the above |
| `server` | Hono app: endpoints, prompt templates, Fireworks adapter, fixture adapter, limits | contracts |
| `experiments` | Node CLI benchmark runner and analysis | contracts, sim, scenarios, search, server adapters |
| `tests` | Vitest: determinism, invariants (fast-check), policy validation, search loop with fixture provider | anything |

## 3. Simulation

- State is one plain JSON-serializable object of integers, strings, booleans and arrays. No classes, no Maps, no floats, no `undefined` fields.
- `tick(scenario, state, physics): void` mutates `state` in place. `fork(state)` is `structuredClone`. A rollout is fork + N ticks.
- `scenario` is immutable shared data. `physics` is a small object of rule parameters (see domain model §8). The live world uses true physics. Rollouts use believed physics. In P0 both are the same object.
- `hash(state)`: FNV-1a 32-bit over `JSON.stringify(state)`. Key order is fixed because state is always built by the same constructor. Logged every 100 ticks.
- Live loop: fixed timestep accumulator at 100 ms per tick, max 5 catch-up ticks per frame. Renderer interpolates unit positions between the last two ticks.
- Performance target: one 1,200-tick rollout under 20 ms on a laptop. Measure in WP1. If met, the search runs on the main thread in slices. If not, move the search into one module Web Worker.

## 4. Search loop

Trigger: a command was accepted, or 300 ticks passed since the last attempt and budget remains.

```
IDLE
 └─ trigger ─► SNAPSHOT   s0 = fork(live), rev0 = live.revision
               GENERATE   in parallel: K provider calls (K=3) with the Briefing
                          + M numeric mutations of incumbent and best-so-far (M=8)
                          + 1 heuristic policy
               VALIDATE   schema, then semantic checks. Invalid → logged with reason.
               ROLLOUT    every candidate and the incumbent from s0, H = 1,200 ticks
               RANK       exports desc, then stalled unit-ticks asc, then energy/export asc
               FEEDBACK   if generation < G (G=3) and budget left: build Briefing from the
                          best candidate's diagnostics, go to GENERATE
               CONFIRM    s1 = fork(live) now. Roll out winner and incumbent from s1.
                          Commit only if winner ≥ incumbent + 1 export.
               COMMIT     register the controller, enqueue set_controller with expectedRevision.
 any state ── live.revision ≠ rev0 ─► abort in-flight calls, restart from SNAPSHOT
```

- Rollouts assume active effects end at their known `untilTick` and no new commands arrive.
- Deduplicate candidates by canonical JSON of the normalized policy, and by identical rollout hash.
- The first valid improvement may be committed early (after generation 1) and replaced later. Do not hold a fix to fill slots.
- Stop conditions: budget exhausted, tab hidden, two generations without improvement.
- Every candidate is kept in the tray with its status: `invalid`, `worse`, `tie`, `winner`, `stale`.

### Virtual clock for experiments

`Provider.propose()` returns the result and measured `latencyMs`. In the browser the live world simply keeps ticking while the call is pending. In `experiments`, the runner advances the live world by `round(latencyMs / 100)` ticks before applying the result (max over parallel calls per generation). Recorded latencies make a run replayable without the network, and benchmarks do not have to run in real time.

## 5. Model I/O

### Provider interface

```ts
interface Provider {
  id: 'fixture' | 'standard' | 'ultrafast';
  propose(b: Briefing, n: number, signal: AbortSignal): Promise<ProposeResult>;
}
```

`fixture` returns canned proposals from `server/fixtures/*.json` after a configurable delay. It is the default when no key is set, and it is labeled in the UI.

### Request shape (server side)

| Part | Content | Cache |
|---|---|---|
| System | Role, rules of the factory, policy language reference, sensor list, JSON schema as text | Stable prefix, identical across calls |
| User | `Briefing` as compact JSON | Changes per call |

- `response_format: {type: "json_schema", json_schema: {name, schema}}`. Fireworks enforces the schema during generation, recommends repeating the schema in the prompt, and notes that this mode disables separate reasoning output [F1][F2]. So the schema puts `diagnosis` first and `policy` second: the model reasons inside the JSON before it commits to numbers.
- The JSON schema is generated per scenario so that lane, machine, crossing and sensor ids are enums.
- `temperature` 0.7 for diversity, different `seed`/nonce per parallel call, `max_tokens` 700 per policy.
- Endpoint: `https://api.fireworks.ai/inference/v1/chat/completions`, OpenAI-compatible [F3].
- Ultra-fast model id as documented: `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` [F3]. Look up the standard-path id for the same weights in the model library; do not guess it. Keep both ids in env vars.
- Record per call: model id, time to first token, total latency, prompt/cached/completion tokens, parse result.

### Three prompts

| Endpoint | Input | Output schema |
|---|---|---|
| `/api/propose` | `Briefing`, `n` (1–3), `mode` | `{proposals: Proposal[]}` |
| `/api/command` | player text, selected entity id, list of valid targets | `{command: Command}` or `{clarify: string, options: Command[]}` |
| `/api/transcribe` | audio ≤ 15 s (webm/opus or wav) | `{text}` |

Transcription uses the pre-recorded Whisper endpoint, model `whisper-v3-turbo`, base URL `https://audio-turbo.us-virginia-1.direct.fireworks.ai` [F4]. Audio is not stored.

### Cost guard

Prices on 2026-12-17 [F5], per 1M tokens input / cached / output: DeepSeek V4.1 Flash 1017 Ultra-fast $1.20 / $0.024 / $4.80; DeepSeek V4.1 Flash standard $0.30 / $0.006 / $1.20.

Estimate, to be replaced by measurement: one proposal call ≈ 1.5k input (mostly cached) + 500 output ≈ $0.003–0.004 on Ultra-fast. One disruption with 3 generations × 3 calls ≈ $0.03.

Limits: per-IP 30 propose calls / 5 min, global daily token budget in memory, body size ≤ 16 KB, `n` ≤ 3. Also set a spend limit in the Fireworks account. When the budget is gone the server answers `{provider: "fixture"}` and the UI says so.

## 6. Web client

| Area | Content |
|---|---|
| Scene | R3F canvas. Ground plane with river, bridges, buildings as primitives, haulers as one `InstancedMesh`, cargo icons, power lines. Colors per ENTROPY §09. |
| Top strip | Exports/min (rolling 30 s), battery %, day/night, policy name, provider badge (live standard / live ultra-fast / fixture), time-to-fix of the last disruption |
| Left | Intervention buttons (three presets from the selected entity), text box, push-to-talk |
| Bottom tray | Candidate cards: origin (model / mutation / heuristic), diagnosis line, forecast exports vs incumbent, sparkline, status. Click = highlight changed lanes on the map and show the policy JSON. |
| Right (collapsible) | Event log, forecast vs actual after the horizon passes, replay controls |

State: the sim state lives outside React in a plain module. React reads it through a `zustand` store that holds only UI state and a tick counter. R3F components read unit positions in `useFrame`, not through React state.

Labels: every number on screen is tagged live, forecast, replay or fixture (ENTROPY §09).

Replay: the run log holds scenario id and version, seed, accepted commands with their ticks, policy commits with their ticks, and checksums. Replay re-runs `tick` and verifies checksums. No model calls.

## 7. XR

- Same scene. Wrap canvas content in `<XR store={store}>` from `@react-three/xr` v6. Controllers and ray pointers are added by default and fire the normal R3F pointer events, so `onClick` on a bridge works in both modes [X1][X2].
- "Enter VR" is a DOM button calling `store.enterVR()`. Feature-detect first.
- Tabletop: put the diorama in a group scaled to about 1.2 m wide at 0.8 m height. No locomotion. Buttons for recenter, rotate, scale.
- In-headset UI: intervention presets and candidate cards as flat panels in the scene (plain meshes + `drei` `Text`). No DOM overlay in VR.
- WebXR needs HTTPS. Local dev over LAN uses `@vitejs/plugin-basic-ssl` [X3].
- Day-one device test (WP0): enter and exit a session, select a cube with a controller, record 3 s of microphone audio inside the session and play it back.

## 8. Deploy

Default: one Node process (Hono) that serves `dist/` and `/api/*`, behind HTTPS on any container host. In-memory limits work because there is one instance. Alternative: static hosting plus serverless functions; then the only hard budget cap is the Fireworks account limit. Decide in WP6.

Env: `FIREWORKS_API_KEY`, `MODEL_STANDARD`, `MODEL_ULTRAFAST`, `DAILY_TOKEN_BUDGET`, `PROVIDER_DEFAULT`.

## 9. Experiments

Question (ENTROPY §10): at what disruption interval does the controller stop recovering, and does faster generation move that point?

| Arm | Proposals | Notes |
|---|---|---|
| R0 | none | Fixed warm-start policy |
| R1 | heuristic only | Congestion-aware rule set written by hand |
| S | mutations only | No model. Same wall-clock budget as the model arms. This is the arm R1 in `02-analysis.md` worries about. |
| A | model, standard path | Same prompts, same K, G, M=0 |
| B | model, Ultra-fast | Same as A |
| H | model Ultra-fast + mutations | The shipped configuration |

Three scenarios (bridge closure, power cut, both) × five seeds × intervals 30 s and 60 s. Metrics per ENTROPY §10: exports over 180 s, time to recover to 90% of reference, minimum battery, valid proposals per second, tokens, cost. Output: JSONL per run in `experiments/out/`, one summary CSV, one chart. Report whichever arm wins.

## Sources

- F1 https://docs.fireworks.ai/structured-responses/structured-response-formatting
- F2 https://docs.fireworks.ai/structured-responses
- F3 https://docs.fireworks.ai/serverless/serving-paths.md (copy dated 2026-11-18 calls Ultra-fast a preview; general availability reported 2026-12-02: https://unite.ai/fireworks-ai-takes-deepseek-v4-1-flash-1017-ultra-fast-out-of-preview)
- F4 https://docs.fireworks.ai/guides/querying-asr-models
- F5 https://docs.fireworks.ai/serverless/pricing
- X1 https://github.com/pmndrs/xr
- X2 https://pmndrs.github.io/xr/docs/migration/from-react-three-xr-5
- X3 https://pmndrs.github.io/xr/docs/getting-started/faq
