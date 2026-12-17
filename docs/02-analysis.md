# Analysis of the idea

## 1. Verdict

Keep the concept. Cut the build. The idea fits the Indie criteria (originality, ambition, works end to end) and it uses generation speed as a game mechanic, which is the sponsor's headline feature. The weak points are schedule and whether the model adds anything a cheap search would not. Both are fixable by design choices in §3.

State on Thu 17 Dec: the folder holds only ENTROPY.md. The Tue and Wed milestones of ENTROPY §11 are not met. About 3.5 days remain (see `01-rules.md`).

## 2. Risks, ranked

| # | Risk | Why it matters | Mitigation |
|---|---|---|---|
| R1 | A cheap non-LLM search beats the model | A rollout of this factory should take milliseconds. Random mutation over 7 numeric knobs (ENTROPY §06) can try thousands of policies per second. The model would be decoration. | Richer policy language with conditional rules (D3). Free-text player interventions that only a model can parse (D6). Hybrid search: model proposes structure, local search tunes numbers (D4). Report a no-LLM search arm honestly. |
| R2 | Speed makes no visible difference | A compact policy is ~300 output tokens. At 250 vs 1,200 tok/s that is ~1.2 s vs ~0.25 s, and time-to-first-token may dominate. | Measure on day one (WP0). If the gap is small, ask for 3 diverse policies with a diagnosis per call (~1.5k tokens) and run 2–3 feedback generations, where latency compounds. Show time-to-deployed-fix, not tokens per second. |
| R3 | Grid traffic simulation eats the schedule | Multi-robot movement on a 4-neighbour grid needs conflict resolution, swap rejection and deadlock recovery. Hard to get deterministic and correct with a weaker coding model. | Road graph with edge capacities and port service queues instead of a cell grid (D2). |
| R4 | Server-authoritative architecture is too much plumbing | Sessions, WebSocket deltas, reconnect, worker pool and per-session CPU limits are days of work and a hosting cost. | Simulation and rollouts run in the browser. Server is a stateless model proxy (D1). |
| R5 | Runtime inference not available or not funded | Nexus account ≠ Fireworks platform account. | WP0 smoke test today. Fixture provider keeps the game playable without a key. Ask Q2. |
| R6 | Voice on Quest | Quest Browser is reported not to implement the Web Speech API (Meta community forum, unofficial: https://communityforums.atmeta.com/discussions/dev-quest/speechrecognition-in-webxr/1168273). Verify on the device. | Record audio in the page, transcribe on the server with Fireworks Whisper (D7). Same path on desktop. Controller presets as fallback. |
| R7 | Stale library knowledge in the coding model | Current majors are new: TypeScript 7, Vite 8, React 19, R3F 9, drei 10, Zod 4, Hono 5 (`05-stack.md`). | AGENTS.md rule: read installed package types/README before using an API. Small dependency set. |
| R8 | Rule ambiguity on outside help | See `01-rules.md` Q1. | Ask today. Disclose. All code goes through Nexus. |
| R9 | Scenario not entangled enough | With ENTROPY §04 numbers the chain needs roughly 3 of 12 haulers for river traffic, and the copper mine sits close to the south bridge. A closure may barely hurt. | Calibration gate in WP2: closure must cost ≥ 30% exports under the fixed policy, and the best known policy must recover at least half of the loss. Tune fleet size, port service time and bridge capacity until it holds. |

## 3. Decisions that change ENTROPY.md

| ID | Decision | Replaces | Reason |
|---|---|---|---|
| D1 | Client-side simulation and rollouts. Stateless server with three endpoints (propose, command, transcribe). No sessions, no WebSocket. | §07 Node-owned sim, WS sessions, worker pool | R4. Public demo scales for free because each visitor's browser does the simulating. Replay is a local log. |
| D2 | Movement on a directed road graph: nodes, edges with travel time and capacity, ports with service time. Grid coordinates stay for placement and rendering. | §04 tick-order step 4 (four-neighbour grid, swaps) | R3. No head-on deadlocks. Congestion still emerges at bridges and ports. |
| D3 | Policy v1 = base settings + up to 6 conditional rules over named sensors. | §06 flat weights JSON | R1. Rules like "if central bridge closed and battery > 50% then backup copper on" are a combinatorial space where diagnosis helps. |
| D4 | Hybrid search. Each generation: K model proposals + cheap numeric mutations of the current best. Same rollouts and ranking for all. | §06 model-only generation slots | R1. Mirrors the AlphaEvolve/OpenEvolve split: model as mutation operator, evaluator as judge. |
| D5 | Single npm package with folders, not a workspace monorepo. | §07 apps/ + packages/ | Less configuration for the coding agent. Import boundaries enforced by a test. |
| D6 | Player verbs for P0: close_crossing, cut_power, slow_machine, slow_loaded_units, add_units. Free text and voice map onto these via the model. | §05 five verbs incl. demand surge and hidden material | No demand model in P0. Hidden material moves to P1. |
| D7 | Voice = push-to-talk recording → server → Fireworks Whisper → command parser. | §09 unspecified speech path | R6. One path for desktop and headset. |
| D8 | Candidate futures are shown as 2D mini-maps with a sparkline, not as extra 3D scenes. | §09 "pin future miniatures" | Cheaper to render on Quest, faster to build. 3D miniatures are P2. |
| D9 | One sandbox mode for P0: running factory, three preset interventions, free text. Chaos scoring and Evolution mode are P1. | §02 three modes | Schedule. |
| D10 | Discovery (Aetherite) is P1, behind a physics seam that exists from day one. | §05 | Schedule. The seam prevents the oracle leak described in ENTROPY §05. |

Unchanged from ENTROPY: deterministic integer simulation, snapshot forks, validated commands with revision checks, the four evidence labels (live / forecast / replay / fixture), never executing model text, honest baselines, Split River Works layout, visual language, video script.

## 4. What the judges should see

1. A stranger closes a bridge with one click and sees output fall.
2. Within a few seconds, candidate futures appear, each with a one-line diagnosis written by the model.
3. The winner is applied and real output recovers. Forecast and actual are shown side by side.
4. A toggle switches standard vs Ultra-fast inference. The time-to-fix counter changes. If measurement shows it does not, show what was measured and say so.
5. A typed or spoken instruction that is not a preset ("make loaded robots half as fast for a minute") works.
6. In the video: opencode on Nexus building a piece of this, and the Usage/Savings screens.

## 5. Track and category

Default: Indie, open-weight only, as ENTROPY §12 proposes. It matches how the team builds (opencode on Fireworks-hosted models). Confirm Q1 before relying on it. If the answer to Q1 is no for open-weight only, the open + closed category has the same prize table (`01-rules.md`).

## 6. Later decisions

D18–D22 (code controllers, worker sandbox, JavaScript output, runtime `auto`, policy fallback) are in `08-code-controllers.md` and override D3 and S1/S4/S7.

D11–D17 are the steering items S1–S7 in `07-steering.md` (Nexus Auto at runtime, build log, category decision, Race mode, XR and voice time-boxes, reduced experiments). §5 above is superseded by S3: the category is an open decision, not a default.
