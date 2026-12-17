# Stack and prior work

Versions and licences are the `latest` tags read from the npm registry on 2026-12-17. Install with `npm install <name>` and commit the lockfile. Several majors are recent; the coding model's memory of their APIs may be out of date, so read the installed types or README before use.

## 1. Runtime dependencies

| Package | Version | Licence | Used for | Link |
|---|---|---|---|---|
| react, react-dom | 19.3.1 | MIT | UI | https://www.npmjs.com/package/react |
| three | 0.187.0 | MIT | 3D | https://www.npmjs.com/package/three |
| @react-three/fiber | 9.8.2 | MIT | React renderer for three | https://www.npmjs.com/package/@react-three/fiber |
| @react-three/drei | 10.7.9 | MIT | Text, controls, helpers. Needs React 19 + fiber 9 | https://www.npmjs.com/package/@react-three/drei |
| @react-three/xr | 6.6.32 | see LICENSE in repo | WebXR session, controllers, pointer events | https://github.com/pmndrs/xr |
| zustand | 5.1.0 | MIT | UI state only | https://www.npmjs.com/package/zustand |
| zod | 4.6.7 | MIT | Contracts and validation | https://www.npmjs.com/package/zod |
| hono | 5.0.3 | MIT | Server routes | https://www.npmjs.com/package/hono |
| @hono/node-server | 2.1.13 | MIT | Node adapter, static files | https://www.npmjs.com/package/@hono/node-server |
| openai | 7.77.0 | Apache-2.0 | Client for the Fireworks OpenAI-compatible endpoint (server only) | https://www.npmjs.com/package/openai |

## 2. Development dependencies

| Package | Version | Licence | Used for | Link |
|---|---|---|---|---|
| typescript | 7.0.2 | Apache-2.0 | Type check (`tsc --noEmit`) | https://www.npmjs.com/package/typescript |
| vite | 8.4.4 | MIT | Dev server and build | https://www.npmjs.com/package/vite |
| @vitejs/plugin-basic-ssl | 2.3.0 | MIT | HTTPS on LAN for Quest testing | https://www.npmjs.com/package/@vitejs/plugin-basic-ssl |
| vitest | 5.1.2 | MIT | Tests | https://www.npmjs.com/package/vitest |
| fast-check | 5.0.1 | MIT | Property tests for invariants | https://www.npmjs.com/package/fast-check |
| tsx | 4.23.16 | MIT | Run server and experiments | https://www.npmjs.com/package/tsx |

P1 only: `ml-levenberg-marquardt` 5.1.0 (MIT) for the lab curve fit. https://www.npmjs.com/package/ml-levenberg-marquardt

## 3. Deliberately not used

| Option | Reason |
|---|---|
| pathfinding, easystarjs | Last published 2022. The road graph has ~20 nodes; Dijkstra is 30 lines. |
| seedrandom | Last published 2022. A uint32 xorshift kept in state is 5 lines and serializes with the world. |
| ECS libraries (bitecs, miniplex) | State is a few arrays. An ECS adds API surface without benefit here. |
| immer | Forks use `structuredClone`; the hot loop mutates in place. |
| better-sqlite3 | Native build. JSON lines are enough for logs. |
| ws / socket.io | No server-side game state (D1). |
| Workspace tools (pnpm workspaces, turbo) | Single package (D5). |
| Vercel AI SDK (`ai`, `@ai-sdk/fireworks`) | Extra abstraction. One `chat.completions.create` call with `response_format` is all that is needed. |
| Web Speech API | Reported missing in Quest Browser. Server transcription works everywhere (D7). |
| Meta IWSDK | Meta's own WebXR framework. Not chosen because the desktop app is React/R3F first. https://developers.meta.com/vr/documentation/web/webxr-overview/ |

## 4. Fireworks services

| Service | Use | Doc |
|---|---|---|
| Chat completions, OpenAI-compatible | Proposals, command parsing | https://docs.fireworks.ai/serverless/serving-paths.md |
| Ultra-fast serving path | Arm B/H and the UI toggle | https://docs.fireworks.ai/guides/serverless-products |
| Structured outputs (JSON schema) | Schema-valid policies and commands | https://docs.fireworks.ai/structured-responses/structured-response-formatting |
| Whisper v3 turbo, pre-recorded | Voice commands | https://docs.fireworks.ai/guides/querying-asr-models |
| Pricing | Budget | https://docs.fireworks.ai/serverless/pricing |
| Nexus / CLI | Development harness | https://docs.fireworks.ai/nexus |

## 5. Projects to learn from

Take ideas and structure. Do not copy code without checking the licence and crediting it in the README.

| Project | What to take | Licence | Link |
|---|---|---|---|
| OpenEvolve | The loop: model proposes a change to a parent given its metrics, an evaluator scores it, the best are kept. Prompt pattern "parent + metrics + ask for an improvement". | Apache-2.0 | https://github.com/algorithmicsuperintelligence/openevolve |
| CodeEvolve | Same family, describes combining a model with a genetic algorithm. Background for D4. | see repo | https://arxiv.org/html/2510.14150v2 |
| Factorio Learning Environment | Closest prior work: LLM agents running a factory sim, scored by throughput. Its authors report that models are weak at spatial reasoning, which supports keeping the model at policy level and away from placement. | see repo | https://arxiv.org/abs/2503.09617 · https://github.com/JackHopkins/factorio-learning-environment |
| pmndrs/xr | XR store, default controllers, pointer events on R3F meshes. Start from its README example. | see repo | https://github.com/pmndrs/xr |
| Meta "WebXR first steps (React)" sample | A complete small Quest game on R3F + React Three XR: controller input, state, audio. Reference for the headset layer. | see page | https://developers.meta.com/vr/documentation/web/web-sample-webxr-first-steps-react/ |
| OpenCode instructions | `AGENTS.md` in the repo root is loaded automatically; extra files via `instructions` in `opencode.json`. | — | https://opencode.ai/docs/rules/ |

## 6. Assets

Start with primitives (boxes, cylinders, instanced meshes) in the ENTROPY §09 palette. This needs no licences and renders fast on Quest. If models are added later, record source and licence per file in `ASSETS.md`.
