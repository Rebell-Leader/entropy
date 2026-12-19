# Decisions and measurements

Dated entries. Facts and numbers only.

## WP0 results (fill in)

| Item | Result | Date |
|---|---|---|
| Model category | | |
| `auto` on the runtime key: status, served model | HTTP 200; response `model` = `deepseek-v4p1-flash-1214-ultrafast` | 2026-12-18 |
| Time to first token / tokens per second | B3 stream 60-line JS: TTFT 894 ms, 1633.4 tok/s decode (1375 ms latency, 53 prompt / 787 completion tokens) | 2026-12-18 |
| Three parallel calls | all HTTP 200, 0 throttled 429; max latency 3583 ms; TTFT 810/937/810 ms; 1422.3/1327.1/1331.2 tok/s | 2026-12-18 |
| Explicit Ultra-fast id | not tested in WP4 step2 (B2–B4 only) | 2026-12-18 |
| Runtime calls visible in Usage | Yes. As reported by Airat from the dashboard on 2026-12-18 midday: about 275M tokens through the CLI and 979k on the API key, all covered by the subscription. | 2026-12-18 |
| Organizer answers Q1–Q4 | Q2: the OpenAI-compatible API may be used by the app during the event (as reported by Airat; no written source saved yet). Q1, Q3, Q4 open. | 2026-12-18 |

`npm run probe` table (key loaded from `.env`, never printed; probe used `max_tokens` adjusted from 2,500 to 4,000 after a 2,500-cap run hit the cap without content; model-call `max_tokens` was later raised to 8,000 after the WP4 gate):

```text
task             status model ttft_ms latency_ms prompt_tok out_tok tok_per_s note
--------------------------------------------------------------------------------------------
B2 simple           200 deepseek-v4p1-flash-1214-ultrafast       -        713 37 16      22.4
B3 stream 60-line    200 deepseek-v4p1-flash-1214-ultrafast     894       1375 53 787    1633.4
B4 parallel #1      200 deepseek-v4p1-flash-1214-ultrafast     810       3583 53 3944    1422.3
B4 parallel #2      200 deepseek-v4p1-flash-1214-ultrafast     937       2575 53 2174    1327.1
B4 parallel #3      200 deepseek-v4p1-flash-1214-ultrafast     810       2998 53 2913    1331.2
B4 summary: max_latency_ms=3583 throttled_429=0
```

## 2026-12-17 22:30 CET · review of WP1 (reviewer)

- `npm run check` green in a second environment: 212 tests, typecheck clean.
- Tick order matches `04` §4. State is integers only. Boundary test present.
- Found: units with an empty path away from their target never replan; jobs cancelled in `to_dest` leave cargo without a job. Both only trigger when no route exists (all crossings closed). Spec `04` §4 step 7 tightened, I10 added, fix sent through `build/STEER.md`.
- WP2 step 1 was done by hand and marked done for the runner.
- Agent's own spec-gap choices (start node `e_hub`, `serviceTicks` 4, edge capacity 4, bridge capacity 2, cooldown 200 ticks, battery starts full) accepted as starter values; WP2 step 5 may tune them.

## 2026-12-17 22:37 CET · WP2 step 5 calibration (obi)

Final tuned values in `src/scenarios/split-river.ts`:

| Knob | Starter | Final |
|---|---|---|
| `fleet.haulers` | 12 | 12 (unchanged; tuned range 10–16) |
| `serviceTicks` (all machines) | 4 | 7 |
| normal edge capacity | 4 | 4 (unchanged) |
| central bridge capacity (`cw↔ce`) | 2 | 3 |
| south bridge capacity (`sw↔se`) | 2 | 1 |
| bridge `lengthTicks` (both bridges) | 6 | 54 |

Warm start (2,400 ticks, seed 1): exports=42, minBattery=1030, hash `9061b657`.

`npm run calibrate` table (1,200 ticks from warm start, two 600-tick export windows):

| experiment | controller | exp600a | exp600b | minBatt | laneTrips |
|---|---|---:|---:|---:|---|
| undisturbed | default | 16 | 13 | 1107 | cu=24 pl=28 wi=27 ge=20 mo=17 bk=0 |
| undisturbed | congestion | 16 | 14 | 1070 | cu=26 pl=24 wi=27 ge=19 mo=29 bk=0 |
| central closed 600 | default | 11 | 7 | 1107 | cu=17 pl=18 wi=18 ge=16 mo=12 bk=0 |
| central closed 600 | congestion | 14 | 11 | 1107 | cu=17 pl=18 wi=25 ge=14 mo=23 bk=7 |
| backup always on | default | 15 | 15 | 0 | cu=17 pl=28 wi=29 ge=23 mo=21 bk=13 |
| backup always on | congestion | 16 | 14 | 1107 | cu=26 pl=24 wi=27 ge=19 mo=29 bk=0 |
| +6 haulers | default | 16 | 15 | 830 | cu=28 pl=30 wi=28 ge=29 mo=30 bk=0 |
| +6 haulers | congestion | 16 | 15 | 830 | cu=28 pl=30 wi=28 ge=29 mo=30 bk=0 |
| undisturbed | backup_guard | 16 | 15 | 617 | cu=17 pl=29 wi=29 ge=24 mo=22 bk=10 |

Targets:
1. Undisturbed ≥ 10 exports per 600 ticks: 16 and 13; warm-start minBattery 1030 > 0 over 2 days.
2. Central closed 600 under `default`: 18 vs 29 exports over 1,200 ticks = 37.9% drop (≥ 30%).
3. `congestion` recovers 25 vs 18 = 63.6% of the loss (≥ 50%).
4. Backup always on minBattery 0; `backup_guard` minBattery 617 > 0.
5. +6 haulers under `default`: 31 vs 29 = +6.9% (< 10%).

## 2026-12-17 22:50 CET · review of WP2 (reviewer)

- `npm run check` green in a second environment (236 tests). `npm run calibrate` reproduces the table above.
- Gate "closure costs ≥ 30%, some controller recovers half" passed: 18 vs 29 exports, `congestion` 25.
- Extra measurement, cumulative exports from the warm start at 1,200 / 2,400 / 3,600 / 4,800 ticks:

| Controller | Central bridge | Exports | Min battery |
|---|---|---|---|
| default | open | 29 / 56 / 83 / 109 | 1051 |
| default | closed 600 | 18 / 45 / 73 / 99 | 1091 |
| default | closed 1,800 | 17 / 34 / 60 / 87 | 1107 |
| backup always on | open | 30 / 55 / 81 / 109 | 0 |
| backup always on | closed 600 | 25 / 51 / 77 / 104 | 0 |
| backup always on | closed 1,800 | 20 / 40 / 67 / 95 | 0 |
| backup_guard | open | 31 / 58 / 87 / 117 | 507 |
| backup_guard | closed 600 | 24 / 54 / 83 / 112 | 547 |
| backup_guard | closed 1,800 | 21 / 40 / 68 / 98 | 469 |

- Finding: an empty battery costs almost nothing, so power is not a binding constraint. Target 6 added to WP2. Rollout cost on split-river: 6–13 ms per 1,200 ticks.
- Bridge crossing now takes 54 ticks (5.4 s) for 3 cells. Accepted; the renderer must show it as a slow crossing.

## 2026-12-17 22:42 CET · WP2 target 6 tuning and review items (obi)

Tuning attempt 1 (single knob): backup mine `draw` 5 → 8 in `src/scenarios/split-river.ts`. `npm run calibrate` now also prints a 4,800-tick power table (default, backup always on, backup_guard).

Power table over 4,800 undisturbed ticks from the warm start:

| Controller | exp1200 | exp2400 | exp3600 | exp4800 | minBattery |
|---|---:|---:|---:|---:|---:|
| default | 29 | 56 | 83 | 109 | 1051 |
| backup always on | 24 | 48 | 72 | 98 | 0 |
| backup_guard | 31 | 58 | 87 | 115 | 106 |

Target 6: backup always on is 14.8% below backup_guard (98 vs 115), with targets 1–5 still holding (undisturbed 29 over 1,200; closure default 18 vs 29 = 37.9% drop; congestion 25 = 63.6% recovery; backup always on minBattery 0, backup_guard 106; +6 haulers 31 vs 29 = +6.9%).

`+6 haulers` rows in `npm run calibrate` are identical under `default` and `congestion` because the controller is still applied but no longer binding: after `add_units` the fleet is 18, every eligible lane is already served, and lane weights/`minUnits` only order assignment among idle units. Verified after 11 ticks: `default` leaves scenario defaults in force, `congestion` installs its own lanes/power order, both with 0 faults; `add_units` does not touch `controllerId` or `settings`.

WP3 clarifications recorded for the next sessions:
- Rollout horizon H = 2,400 ticks for candidates and for the confirm rollout.
- `rollout` resets `state.stats` on the fork before running, so a `RolloutSummary` covers only the horizon.
- X6 compiles once per candidate; both determinism rollouts use the same compiled function instance in the same worker, each from a fresh fork of the same snapshot. Hidden state then gives different hashes and is rejected. `nondeterministic.js` is the right fixture.
- X2 static check rejects any top-level statement other than the single `function decide(obs)` declaration.
- After WP3 step 4, tests and `experiments/calibrate.ts` run the real `.js` fixture sources through the worker host; the mirrored TypeScript controller bodies are deleted so they cannot drift.
- `demo:headless` prints, for the same snapshot: incumbent, the `congestion.js` heuristic, and the winner.

## 2026-12-17 23:52 CET · WP3 step 4 (obi)

`NodeRolloutHost` now exists on `worker_threads` with the X5–X8 pipeline, and `npm run calibrate` plus the fixture tests run the real `.js` sources through it. The mirrored TypeScript controller bodies are deleted.

Calibration table after the change (1,200 ticks from warm start, minBattery now in percent):

| experiment | controller | exp600a | exp600b | minBatt% | laneTrips |
|---|---|---:|---:|---:|---|
| undisturbed | default.js | 16 | 13 | 46 | cu=24 pl=28 wi=27 ge=20 mo=17 bk=0 |
| undisturbed | congestion.js | 16 | 14 | 42 | cu=26 pl=24 wi=27 ge=19 mo=29 bk=0 |
| central closed 600 | default.js | 11 | 7 | 46 | cu=17 pl=18 wi=18 ge=16 mo=12 bk=0 |
| central closed 600 | congestion.js | 13 | 12 | 46 | cu=16 pl=19 wi=24 ge=16 mo=23 bk=6 |
| backup always on | policy:backup-always | 15 | 9 | 0 | cu=19 pl=27 wi=27 ge=25 mo=17 bk=10 |
| +6 haulers | default.js | 16 | 15 | 34 | cu=28 pl=30 wi=28 ge=29 mo=30 bk=0 |
| +6 haulers | congestion.js | 16 | 15 | 34 | cu=28 pl=30 wi=28 ge=29 mo=30 bk=0 |
| undisturbed | backup_guard.js | 15 | 16 | 4 | cu=20 pl=28 wi=29 ge=24 mo=19 bk=7 |

Power table over 4,800 undisturbed ticks:

| controller | exp1200 | exp2400 | exp3600 | exp4800 | minBatt% |
|---|---:|---:|---:|---:|---:|
| default.js | 29 | 56 | 83 | 109 | 43 |
| policy:backup-always | 24 | 48 | 72 | 98 | 0 |
| backup_guard.js | 31 | 58 | 87 | 115 | 4 |

Design note: the “backup always on” row is now a policy controller (`policy:backup-always`) because real fixture code cannot be wrapped to force a setting; `default.js`, `congestion.js` and `backup_guard.js` run as real fixture sources. Targets 1–6 still hold with the table above.

## 2026-12-18 00:14 CET · WP3 review A–D (obi)

- A: static check rejects any backtick as `banned: template literal`; `compile.ts` builds shadow names from `globalThis` and its prototype chain (valid strict-mode parameters, minus the allowlist, plus fixed names; `Math` frozen without `random`), and disables `constructor` on Function, generator, async and async-generator prototypes via `Object.defineProperty`. New fixtures `escape_template.js`, `escape_global.js`, `escape_generator.js` exercised through `NodeRolloutHost`.
- B: `defaultHeuristicController` removed; `heuristic` is caller-supplied. Loop commits whichever valid candidate ranks first.
- C: `server/fixtures/proposals/` has `backup-first.js`, `south-meter.js`, `night-power.js`; `FixtureProvider` serves them in deterministic rotation; candidates deduplicate code by source text after stripping comments.
- D: loop confirms and commits after each generation when the best candidate beats the incumbent by ≥1 export, updates the incumbent, continues from a fresh snapshot, stops after two consecutive no-improvement generations or `maxGenerations`, and logs `controller.commit` per improvement.
- `npm run check` green: 22 files, 275 tests.

New `npm run demo:headless` output:

```text
ENTROPY headless demo · Split River Works · seed 1
snapshot: tick=2402 revision=1 hash=0c04a66a exports=42
[tick 2401] command close_crossing bridge_central 600 ticks (accepted)
[tick 2402] search start (provider=fixture)

candidates (rollout from the search snapshot, horizon 2400):
  incumbent-1            origin=incumbent status=evaluated forecast= 45
  g1-model-0-0           origin=model     status=worse     forecast= 50 diagnosis=backup-first: central closure starves copper; switch to the eastern backup mine first.
  g1-model-1-0           origin=model     status=worse     forecast= 52 diagnosis=south-meter: the south bridge becomes the only route and queues grow after a central closure.
  g1-model-2-0           origin=model     status=worse     forecast= 53 diagnosis=night-power: a closure plus night power shortages stall assembly before the mills.
  g1-mut-0               origin=mutation  status=worse     forecast= 45
  g1-mut-1               origin=mutation  status=worse     forecast= 45
  g1-heuristic           origin=heuristic status=winner    forecast= 54
  g2-model-0-0           origin=model     status=stale     forecast=  - diagnosis=backup-first: central closure starves copper; switch to the eastern backup mine first.
  g2-model-1-0           origin=model     status=stale     forecast=  - diagnosis=south-meter: the south bridge becomes the only route and queues grow after a central closure.
  g2-model-2-0           origin=model     status=stale     forecast=  - diagnosis=night-power: a closure plus night power shortages stall assembly before the mills.
  g2-heuristic           origin=heuristic status=stale     forecast=  -

same-snapshot baselines (horizon 2400):
  incumbent (default policy): 45 exports
  congestion.js heuristic:    54 exports
  winner (heuristic code): 54 exports

result: committed · improvements=1 generations=2
commits:
  [tick 2402] commit candidate=g1-heuristic controller=ctrl_1_1_1_g1-heuristic (expectedRevision=1)
    confirm winner=+54 incumbent=+45
exports before: 42 (live at closure)
exports after (forecast, horizon 2400): +54 winner vs +45 incumbent; total 96
```

## 2026-12-18 00:15 CET · review of WP3 (reviewer)

- `npm run check` green in a second environment (269 tests). `npm run demo:headless` reproduces: incumbent 45, `congestion.js` 54, committed at tick 2402.
- Milestone "fix works headless" reached about 22 hours before its Friday 22:00 date.
- Found: (1) template literals bypass the banned-word scan; (2) fixed shadow list leaves other globals reachable; (3) generator and async function constructors not disabled; (4) the loop's default heuristic was weakened to make a test pass; (5) fixture provider returns the heuristic itself as the model answer; (6) no early commit. All six sent through `build/STEER.md` items A–D.

## 2026-12-18 00:30 CET · review of the A–D fixes (reviewer)

- `npm run check` green in a second environment (275 tests). `demo:headless`: incumbent 45, fixture proposals 50 / 52 / 53, `congestion.js` heuristic 54 and committed after generation 1. The heuristic competes unweakened and wins in fixture mode.
- Sandbox: template literals rejected, shadow list built from the realm's globals, generator and async constructors disabled. Accepted.
- Open: candidates are re-evaluated across generations (sent through `build/STEER.md`).

## 2026-12-18 09:54 CET · WP4 steps 6–7 live proposal gate (obi)

- HTTP `Provider` wired into `runSearchLoop` path; `npm run exp` started the local Hono server in live mode, requested 20 proposals (batches of 3, horizon 2,400, closure snapshot tick 2402), and evaluated every proposal through `NodeRolloutHost`.
- Attempt 1 (`max_tokens` 4,000, original prompt): **3/20 passed (15.0%)**; 17 failures, all `no_code`; served models: `deepseek-v4p1-flash-1214-ultrafast` 17, `glm-5p3` 3. Diagnosis: the reasoning model spent all 4,000 completion tokens before emitting a code block.
- Prompt/parameter changes: shortened the 15-rule contract, added `backup_guard.js` as a third example, added “keep reasoning brief”; raised model-call `max_tokens` 4,000 → 8,000; kept K=3 (probe showed 0 throttled 429s); prompt ~2,136 tokens. Snapshot updated.
- Attempt 2 (same 20-proposal run): **20/20 passed (100.0%)**; rejections by rule X2–X8 all 0; served models: `deepseek-v4p1-flash-1214-ultrafast` 18, `glm-5p3` 2. Gate ≥ 50% passed.

## 2026-12-18 10:07 CET · WP4 quality, reasoning effort, hardening (obi)

### A. Live quality run (first run, before tuning)

Per-proposal JSONL written to `experiments/out/2026-12-18T09-02-39-972Z-proposals.jsonl` (fields: index, model, variant, ttftMs, latencyMs, promptTokens, completionTokens, cachedTokens, valid, rule, reason, exports).

- 20 proposals, closure snapshot tick 2402, horizon 2,400, incumbent 45, `congestion.js` heuristic 54.
- Pass rate: **20/20 (100%)**; exports valid: min **47** / median **53** / max **54**.
- Beat incumbent (>45): **20**; reach heuristic (>=54): **2**; exceed heuristic (>54): **0**.
- Latency: median **3547 ms**, p90 **5378 ms**; completion tokens median **1773**.
- Per served model:
  - `deepseek-v4p1-flash-1214-ultrafast` (16): 16/16 pass; exports 50 / 53 / 54; beat 16, reach 2, exceed 0; latency median 3456 ms, p90 5378 ms; completion median 2201.
  - `glm-5p3` (4): 4/4 pass; exports 47 / 52 / 53; beat 4, reach 0, exceed 0; latency median 4010 ms, p90 8025 ms; completion median 548.
- Mutation-only baseline: wall budget **10641 ms** (median latency × 3), **922** policy mutations evaluated, best exports **51**.

Full loop live (`npm run demo:headless -- --live`, K=3, 3 generations, heuristic included) — first run set (default reasoning):

| Run | Commits (wall seconds, candidate, confirm winner vs incumbent) | Final forecast vs heuristic | Total wall |
|---|---|---|---|
| 1 | +7.91 s `g1-heuristic` 54 vs 45 | 54 vs 54 | 26.28 s |
| 2 | +7.37 s `g1-heuristic` 54 vs 45; +18.53 s `g3-model-1-0` 55 vs 54 | 55 vs 54 | 18.53 s |
| 3 | +9.04 s `g1-heuristic` 54 vs 45 | 54 vs 54 | 24.44 s |

### B. Token and latency control

- From A, median completion tokens per proposal = **1773**. Tokens per disruption = K(3) × generations(3) × 1773 = **15,957**; × 200 disruptions = **3,191,400**. Updated `DAILY_TOKEN_BUDGET` default from 100,000 to **3,191,400** in `server/app.ts`, `server/limits.ts` and `.env.example`.
- Documented reasoning control: `reasoning_effort` on `POST /v1/chat/completions` — https://docs.fireworks.ai/api-reference/post-chatcompletions (DeepSeek V4.1 accepts `low`, `medium`/`high`/`xhigh`, `max`, and `none`/false to disable thinking).
- 10-proposal comparison (closure snapshot, horizon 2,400):

| Setting | Pass | Median exports | Median latency | Median completion tokens | Exports / latency-second |
|---|---:|---:|---:|---:|---:|
| default (omitted) | 10/10 | 53 (A run: 53) | 3547 ms (A run) | 1773 (A run) | 14.9 |
| `low` | 10/10 | 52.5 | 3348 ms | 2438.5 | 15.7 |
| `none` (thinking disabled) | 10/10 | 53 | 1181 ms | 440.5 | 44.9 |

- `none` gives the most exports per second of latency and far fewer tokens, so `REASONING_EFFORT=none` is now the server default (and in `.env.example`).
- Tuned 20-proposal rerun with `reasoning_effort: none`: **19/20 passed (95.0%)**; exports min 48 / median 53 / max 55; beat incumbent 19, reach heuristic 5, exceed 2; latency median **1214 ms**, p90 **1403 ms**; completion median **414.5**; one failure `[X5] smoke test: call 1: invalid settings`; mutation-only baseline wall 3642 ms, 286 evaluated, best exports 50. JSONL: `experiments/out/2026-12-18T09-06-24-676Z-proposals.jsonl`.
- Tuned full loop live runs (default `reasoning_effort: none`):

| Run | Commits (wall seconds, candidate, confirm winner vs incumbent) | Final forecast vs heuristic | Total wall |
|---|---|---|---|
| 1 | +2.38 s `g1-heuristic` 54 vs 45 | 54 vs 54 | 6.96 s |
| 2 | +2.20 s `g1-heuristic` 54 vs 45 | 54 vs 54 | 13.30 s |
| 3 | +2.32 s `g1-heuristic` 54 vs 45 | 54 vs 54 | 6.29 s |

### C. Server hardening

- `parentSource` capped at 8,000 characters and required to pass `staticCheck`; rejection list capped at 3 entries of 200 characters each; invalid requests return 400.
- Every extracted proposal is run through `staticCheck` on the server; only passing proposals are returned, failures appear as `rejected: [{ rejected: reason }]`. Static-check implementation moved to `src/contracts/static-check.ts` (search re-exports) to keep the server import boundary.
- `clientIp` trusts `x-forwarded-for`/`x-real-ip` only when `TRUST_PROXY=1`; otherwise uses the Node connection remote address (`local` fallback in in-process tests).
- `npm run check` green: 28 files, **299 tests**.

## 2026-12-18 10:10 CET · review of WP4 (reviewer)

- `npm run check` green in a second environment (296 tests).
- Runtime path confirmed by the probe: model id `auto` answers, served by `deepseek-v4p1-flash-1214-ultrafast` (18–19 of 20) and `glm-5p3`; 1,300–1,600 tokens/s; three parallel calls without throttling.
- Not yet measured: forecast exports of live controllers against the incumbent (45) and the heuristic (54), latency and tokens per proposal, cost against the plan. Sent through `build/STEER.md` item A.
- Server: client-supplied `parentSource` reaches the prompt unchecked; `x-forwarded-for` trusted from any client; daily token default likely too low. Sent through items B and C.
- Milestone "live code via auto" reached headless on Friday 09:54, planned for Saturday 14:00. The client (WP5) is now the critical path.

## 2026-12-18 13:20 CET · review of WP5 and of the live quality run (reviewer)

- `npm run check` green in a second environment (317 tests); `vite build` succeeds (main bundle 1.3 MB, 362 kB gzip). Page not yet seen rendered by the reviewer.
- Reading of the 10:07 numbers: a controller written by `auto` in about 1.2 s recovers 8 of the 9 exports the hand-written heuristic recovers (53 vs 54, incumbent 45) and beats mutation-only search in equal time (50–51). It exceeded the heuristic in 2 of 20 single proposals and once in six full-loop runs. The model does not yet beat a person who wrote rules for this exact disruption.
- Consequence for the page: the hand-written controller becomes a labeled reference, not a candidate, otherwise it is always the first commit. Consequence for evidence: the claim to test is generality across disruptions nobody wrote rules for (suite in `build/STEER.md` item B).
- Client findings: search incumbent is always the default policy; candidates reach the tray only when the search ends. Sent through `build/STEER.md` item A.

## 2026-12-18 13:45 CET · first look at the page (reviewer, built-in browser at localhost:5173)

- Page loads, factory runs, presets and preview work, closing the central bridge is accepted and shown (red bridge, south queue 6).
- Blocking: search fails in the browser with "Failed to execute 'fetch' on 'Window': Illegal invocation" (unbound `fetch` in `HttpProvider`). No test ran in a browser, so WP5 step 5 "end to end in the browser" was not actually met.
- 3D scene is not readable yet (no labels, roads, cargo or status; haulers nearly invisible). The 2D debug view is clearer. Scene spec sent through `build/STEER.md` section V.
- Server was in fixture mode during this look.

## 2026-12-18 13:19 CET · generality suite (first recorded run, before any prompt tuning)

- Command: `npm run exp -- --suite`. Results: `experiments/out/2026-12-18T12-19-49-955Z-suite.json` and `experiments/out/2026-12-18T12-19-49-955Z-suite.md`.
- Each disruption applied from the Split River warm start (seed 1), horizon 2,400, then two ticks before the search snapshot.
- Arms: default controller; `congestion.js`; mutation-only policy search for the same wall-clock budget as the mean of the 3 model runs for that disruption (local rollout host); model loop with `heuristicMode: 'reference'`, K=3, up to 5 generations, stop after 2 generations without improvement, 8 policy mutations per generation, 3 runs per disruption.
- Forecast exports = final committed controller's confirm forecast on the disruption snapshot (or the incumbent default rollout when no commit occurred). Seconds are measured from search start to `controller.commit`; calls and completion tokens are per model run from the HTTP provider; served models are as reported by the API. Key was loaded from `.env` only and never printed or written to results.

| Disruption | Default | congestion.js | Mutation-only (equal wall) | Model (3 runs) |
|---|---:|---:|---:|---|
| central bridge closed 600 | 45 | 54 | 51 (14.6s) | 54 / 54 / 55 |
| south bridge closed 600 | 56 | 57 | 59 (14.4s) | 58 / 58 / 58 |
| both bridges closed 300 | 50 | 53 | 55 (11.1s) | 54 / 52 / 55 |
| cut_power firm 50% for 1200 | 53 | 53 | 55 (18.8s) | 57 / 56 / 56 |
| slow_loaded_units factor 3 for 900 | 44 | 46 | 52 (8.1s) | 51 / 51 / 51 |
| slow_machine refinery factor 3 for 900 | 44 | 44 | 47 (14.5s) | 47 / 47 / 47 |

Model arm details:

| Disruption | Run | Forecast | First commit | Best commit | Wall | Calls | Completion tokens | Served models |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| central bridge closed 600 | 1 | 54 | 7.74s | 18.50s | 24.23s | 12 | 6746 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| central bridge closed 600 | 2 | 54 | 2.10s | 2.10s | 5.74s | 9 | 3649 | deepseek-v4p1-flash-1214-ultrafast |
| central bridge closed 600 | 3 | 55 | 6.32s | 9.83s | 13.96s | 15 | 7963 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| south bridge closed 600 | 1 | 58 | 2.10s | 2.10s | 11.84s | 9 | 4503 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| south bridge closed 600 | 2 | 58 | 5.58s | 5.58s | 16.67s | 9 | 4263 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| south bridge closed 600 | 3 | 58 | 5.51s | 5.51s | 14.55s | 9 | 4557 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| both bridges closed 300 | 1 | 54 | 2.34s | 2.34s | 6.83s | 9 | 3836 | deepseek-v4p1-flash-1214-ultrafast |
| both bridges closed 300 | 2 | 52 | 6.40s | 6.40s | 15.16s | 9 | 4271 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| both bridges closed 300 | 3 | 55 | 2.05s | 2.05s | 11.44s | 9 | 3978 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| cut_power firm 50% for 1200 | 1 | 57 | 2.14s | 12.31s | 30.72s | 12 | 6743 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| cut_power firm 50% for 1200 | 2 | 56 | 8.65s | 8.65s | 12.32s | 9 | 4742 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| cut_power firm 50% for 1200 | 3 | 56 | 8.15s | 9.85s | 13.47s | 12 | 6114 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| slow_loaded_units factor 3 for 900 | 1 | 51 | 2.17s | 2.17s | 9.79s | 9 | 4197 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| slow_loaded_units factor 3 for 900 | 2 | 51 | 2.10s | 2.10s | 8.78s | 9 | 3784 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| slow_loaded_units factor 3 for 900 | 3 | 51 | 2.11s | 2.11s | 5.79s | 9 | 4310 | deepseek-v4p1-flash-1214-ultrafast |
| slow_machine refinery factor 3 for 900 | 1 | 47 | 6.78s | 10.36s | 20.61s | 15 | 9576 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |
| slow_machine refinery factor 3 for 900 | 2 | 47 | 1.99s | 4.08s | 7.91s | 12 | 5745 | deepseek-v4p1-flash-1214-ultrafast |
| slow_machine refinery factor 3 for 900 | 3 | 47 | 6.17s | 7.91s | 14.97s | 12 | 5299 | deepseek-v4p1-flash-1214-ultrafast, glm-5p3 |

Medians:

| Disruption | Model median forecast | Model median first commit | Model median best commit | Model median completion tokens | Mutation-only forecast |
|---|---:|---:|---:|---:|---:|
| central bridge closed 600 | 54 | 6.32s | 9.83s | 6746 | 51 |
| south bridge closed 600 | 58 | 5.51s | 5.51s | 4503 | 59 |
| both bridges closed 300 | 54 | 2.34s | 2.34s | 3978 | 55 |
| cut_power firm 50% for 1200 | 56 | 8.15s | 9.85s | 6114 | 55 |
| slow_loaded_units factor 3 for 900 | 51 | 2.11s | 2.11s | 4197 | 52 |
| slow_machine refinery factor 3 for 900 | 47 | 6.17s | 7.91s | 5745 | 47 |

## 2026-12-18 14:35 CET · second look at the page and reading of the generality suite (reviewer)

- Page, fixture mode: closure → four cards with sparklines → winner committed → source shown; time to fix 0.44 s; hand-written reference shown. The `fetch` bug is gone.
- Still open: scene too small and labels overlap; no time-series of live output, so the dip and recovery are not visible; forecasts use two horizons (1,200 and 2,400). Sent through `build/STEER.md` V2 and H.
- Generality suite (13:19 entry): all arms beat the default in every disruption. Model arm vs mutation-only at equal wall time: model ahead in central closure (54–55 vs 51) and firm power cut (56–57 vs 55); behind by 1 in south closure and slowed loaded units; mixed in both-bridges (52–55 vs 55); tie in slowed refinery. Median first commit of the model arm 2.1–8.2 s.
- Reading: the settings a controller can choose are few, so brute-force mutation reaches the same ceiling within 10–20 s. The data does not support "the model beats search". It supports: fast first fix, readable diagnosis, parity on final output.
- Decision: no change to the controller's action space before submission. Remaining effort goes to the scene, text commands, deployment and the video.

## 2026-12-18 15:40 CET · third look at the page, live mode (reviewer)

- Closing the central bridge in the browser with `PROVIDER_DEFAULT=live`: first controller from `deepseek-v4p1-flash-1214-ultrafast` committed 1.82 s after the command (forecast 52 vs 48 for the running controller; hand-written reference 52). A second commit followed; the search ended after generation 5 at about 16 s.
- Scene after V2: top-down map fills the canvas, labels small, haulers and the south-bridge queue visible, live exports/min chart with command and commit markers.
- Open: float formatting; the chart shows no dip because the fix arrives before output falls, so the avoided loss is invisible; banner covers the map; two label collisions. Sent through `build/STEER.md` P1–P6.

## 2026-12-18 15:55 CET · review of WP6 (reviewer)

- Public URL https://entropy-oxj9.onrender.com/ loads in live mode (checked in a browser). Typed command "a storm hits: robots carrying cargo move at a third of their speed for a minute and a half" was parsed to "Slow loaded haulers · x3 · 90 s". Not confirmed further in this check.
- Hosting is Render's free plan: it spins down after 15 minutes without traffic and the next request takes about a minute (https://render.com/articles/do-render-apps-sleep-or-have-cold-starts). Decision needed before judging: paid instance or a keep-alive.
- Voice cut: the audio endpoint answered 503 / 403 for the Nexus key (build log 13:29). Recorded as cut, endpoint kept.
- Remaining before freeze: `build/STEER.md` P1–P6, XR clip box, chart figure from the suite, README check, video.

## 2026-12-18 16:45 CET · fourth look at the page, live mode (reviewer)

- Central bridge closed 3 min: first controller committed after 1.80 s (`deepseek-v4p1-flash-1214-ultrafast`), winner forecast 41 vs 32 for the running controller, hand-written reference 39.
- Fixed since the third look: number formatting; chart has a forecast zone and legend.
- Open: forecast lines not actually drawn; HUD forecast (29) disagrees with the card (41 vs 32); Iron mine label missing, Assembly label hidden, right-edge labels clipped; no reset button. Sent through `build/STEER.md` Q1–Q6.
- Hosting: free plan kept, cold start to be stated in the README (Airat's decision).
- XR: optional 3-hour box on Saturday after the web polish, with a 90-minute gate; notes added to `build/WP7-extras.md`.

## 2026-12-18 21:15 CET · check after Q1–Q6 (reviewer)

- `npm run check` green in a second environment (see count in the reviewer's message of this time).
- The page could not be looked at: the local dev server was not running, and the public URL https://entropy-oxj9.onrender.com/ and its `/api/health` answered HTTP 502 ("Bad Gateway", Render page) on six attempts over about five minutes, 21:07–21:13 CET. Last successful public check by the reviewer: 15:55 CET.
- The production start command boots in the reviewer's environment: `tsx server/index.ts` with `NODE_ENV=production` answered `/api/health` 200 after 0.5 s, about 155 MB resident memory. The 502 is therefore not reproduced locally; cause unknown, to be read from the Render dashboard (events and logs).
- Q1–Q6 not visually verified yet.

## 2026-12-18 21:45 CET · fifth look, Vercel deployment (reviewer)

- https://entropy-ten-pied.vercel.app/ loads in live mode at 1,280 × 720. Render URL still 502 at this time; Vercel is the public demo.
- Central bridge closed 3 min: first commit after 3.55 s, three commits, final forecast 41, hand-written reference 41. Third winner derived from the second (parent source shown). Model names on cards: `deepseek-v4p1-flash-1214…` and `glm-5p3`.
- Q1–Q6 seen working: forecast lines drawn, HUD forecast equals the committed controller's, banner as a strip, "what changed" line on the card, reset button, layout at 1,280 × 720.
- Open: a winner card's forecast changed from 37 to 41 after later commits; three cards labelled "winner"; Iron mine label missing and Assembly label cut off. Sent through `build/STEER.md` S1–S3.
- Hosting: the Render service at https://entropy-oxj9.onrender.com is retired; https://entropy-ten-pied.vercel.app is the public demo.

## 2026-12-19 13:38 CET · WP8 step 8 frame-time check (builder)

- Environment: Chromium headless at 1920 × 1080 (canvas 1280 × 693), software WebGL renderer `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))`, no GPU; built app served with fixture provider; fixture searches triggered every 800 ms during the 5 s sample.
- High detail: 160 frames in 5 s, average frame time 31.4 ms (32.0 fps), p95 66.7 ms, max 100 ms.
- Low detail (shadows and chimney smoke off): 232 frames in 5 s, average frame time 21.6 ms (46.4 fps), p95 33.4 ms, max 116.6 ms.
- This is a software-renderer measurement, not a laptop-GPU measurement; the 60 fps laptop target could not be verified in this environment. Low detail gives about 1.45× the frame rate here; shadow map was reduced from 2048 to 1024 and road dashes are instanced in the same pass.

## 2026-12-19 13:50 CET · look at WP8, branch `wp8-visual` (reviewer)

- Seen at 1,280 × 720 on localhost: distinct machine shapes, smelter smoke, vehicles with cargo, dashed roads, bridge rails, closed-bridge barrier with countdown, new palette.
- Open: map occupies about 500 × 290 px of the screen; scene too dark; still reads as a top view; Iron mine label missing; command marker looks like an output collapse; a failed `/api/propose` (502, API server not running during this look) ends the search with no candidates. Sent through `build/STEER.md` items 1–6.

## 2026-12-19 14:10 CET · second look at WP8 (reviewer)

- Accepted with one layout fix (`build/STEER.md` L1): canvas still 44% of the viewport height at 1,280 × 720, idle tray still about 190 px.
- Seen working in live mode: brighter scene, accent colours, taller buildings, Iron mine label, red command and green commit markers, forecast lines, backup mine switched on by the committed controller, truck queue at the south bridge.

## 2026-12-19 14:30 CET · look at L1 and WP9 on the Vercel deployment (reviewer)

- `master` at b7de5ab, 395 tests green in the reviewer's environment. At 1,280 × 720: canvas 490 px high with an idle tray, 359 px with candidate cards (L1 targets 450 and 330). Accepted.
- Chaos round played once in live mode: Close Central bridge · 3 min at effective tick 2630; first commit 2.52 s later; 3 commits; end card 72.2%, worst 600 ticks 50.0%, median time to fix 6.6 s.
- Reviewer measurement, deterministic, warm start seed 1, 1,800 ticks, command at tick 2630 (exports of 43 in the undisturbed reference):

| Intervention | Controller | Exports | Current formula | Total ratio | Worst 600-tick stretch (sum ratio) |
|---|---|---|---|---|---|
| Central closed 3 min | default, unchanged | 26 | 59.3% | 60.5% | 28.6% |
| Central closed 3 min | `congestion.js` 25 ticks after the command | 33 | 71.8% | 76.7% | 50.0% |
| Central closed 60 s | default, unchanged | 35 | 75.9% | 81.4% | 53.8% |
| Central closed 60 s | `congestion.js` | 40 | 83.8% | 93.0% | 76.9% |
| South closed 3 min | default, unchanged | 43 | 100% | 100.0% | 100.0% |
| South closed 3 min | `congestion.js` | 43 | 90.7% | 100.0% | 92.9% |
| Central 3 min at +100, South 60 s at +400 | default, unchanged | 18 | 43.5% | 41.9% | 7.1% |
| Central 3 min at +100, South 60 s at +400 | `congestion.js` | 24 | 52.3% | 55.8% | 15.4% |

- Reading: the live round with controller rewrites (72.2%) sits about 13 points above the same round with the unchanged default controller (59.3%) and level with the hand-written heuristic (71.8%). The per-window formula from WP9 step 1 gives 90.7% to a run with the full 43 exports, so it is replaced by the total ratio (`build/STEER.md` T1). The end card gets the "without the controller rewrites" value (T2) and a per-intervention time to first fix (T3).
- The south bridge alone does not hurt the default controller. A player needs the central bridge to do damage; the worst combination measured here leaves the default at 41.9% and the heuristic at 55.8%.

## 2026-12-19 14:34 CET · look at T1–T3 on the Vercel deployment (reviewer)

- The previous entry is headed 14:30 CET; by the commit times it was written about 14:15 CET.
- `master` at 42211a3, 399 tests green in the reviewer's environment. T1–T3 accepted.
- Round played in live mode: Close Central bridge · 3 min at tick 2493, typed command "close the south bridge for one minute" at tick 2788. End card: 60.5% of normal output, without the controller rewrites 41.9%, worst 600 ticks 14.3% against 7.1%, 4 commits, median time to first fix 4.2 s (4.35 s and 3.98 s), fixed 2 of 2. Exports in the round 26 of 43; the counterfactual 41.9% corresponds to 18 of 43.
- Defect found from the downloaded log (154 records): a third search, started when the south bridge reopened at tick 3389 with the revision still 2, reused the ids `ctrl_2_1_1_g1-model-2-0` and `commit_2_1_1_g1-model-2-0`. The commit was rejected with `duplicate_id` and the search ended. The sim worker also replaces a registered controller when the same id is registered again, so a repeat under the active controller's id would change running code without a command. Sent as `build/STEER.md` U1, with U2 (end card needs scrolling at 720 px) and U3 (command preview prints the selected crossing's queue, not the targeted one).
- Consequence for the numbers above: the 60.5% of this round was reached with the last re-search lost. It is a lower bound for this pair of interventions, not a measurement of the fixed loop.

## 2026-12-19 14:52 CET · look at U1–U3 on the Vercel deployment (reviewer)

- `master` at b2b590f. Tests in the reviewer's environment: 405 of 405 green in two of three full runs; one run failed "continues with mutation candidates when the provider always rejects" (`no_improvement` instead of `committed`). Reproduced in 2 of 3 runs under CPU load. Cause: the rollout watchdog counts worker start-up and queue time. Sent as `build/STEER.md` V1, scheduled for 18:00 CET.
- U1–U3 accepted. Same two interventions replayed (central 3 min at tick 2495, south 1 min at tick 2713): unique ids, no rejected commit, re-search at the reopening ended with no improvement. End card 55.8% against 46.5% without the controller rewrites (24 and 20 of 43 exports), 4 commits, median time to first fix 3.8 s.
- Two live rounds with these two interventions so far: 60.5% against 41.9% (south closed at tick 2788, last re-search lost to the id defect) and 55.8% against 46.5% (south closed at tick 2713). The gap depends on when the second bridge is closed; quote a round's own pair of numbers, not a general figure.
- Second generality suite, run by the agent on 19 Dec (`experiments/out/2026-12-19T13-25-26-365Z-suite.md`), model median against mutation-only at equal wall time: 54/51, 59/59, 53/55, 55/55, 51/46, 46/47. On 18 Dec it was 54/51, 58/59, 54/55, 56/55, 51/52, 47/47. Across both runs the model is ahead in 4 of 12 cells, level in 3, behind in 5, never by more than 5 exports either way. The mutation-only arm for slow loaded haulers moved from 52 to 46 between runs, so the comparison is noisy at this sample size. The wording stays: the model commits a working fix in about 2 to 5 seconds; it is not shown to beat mutation search on final output.
- The recorded suite outputs contain no `timeout` entries. They are summaries, so this does not prove that no candidate was lost to the watchdog during those runs.

## 2026-12-19 16:30 CET · rubric, 16:11 review, WP11 (reviewer)

- The judging rubric is now published (https://ultra-fast-buildathon.fireworks.ai/rubrics): Indie is User value 40%, Technical execution 30%, Presentation and demonstration 25%, Documentation 5%. `docs/01-rules.md` and `docs/07-steering.md` were written before it and list different criteria. Submission guide (https://ultra-fast-buildathon.fireworks.ai/what-to-submit): video aim 4 minutes, recording stops at 5; description 180 characters covering users, problem and solution; deadline Sunday 20 Dec 8:59 PM PST, which is Monday 05:59 CET.
- Correction to the 14:52 entry: the suite of 19 Dec (`2026-12-19T13-25-26-365Z`) was run on branch `wp10-dispatch` with the prompt that offers the `assign` hook. It is not a second run of the system on `master`, and the pooled "4 of 12 ahead, 3 level, 5 behind" count mixes two different model arms. For `master` only the 18 Dec suite exists: model median ahead of mutation-only in 2 of 6, level in 1, behind in 3. The wording decision does not change.
- WP10 closed: gate 2 of 6, fault-budget defect recorded by the agent at 14:56 CET, branch unmerged.
- The 16:11 review (Codex, GPT-6, no code changes) is adopted in substance. Checked against the repository: README line 78 claims every arm beats the default, which is false for `congestion.js` in two disruptions; `experiments/out/` is ignored by Git; the suite's model arm runs 3 model calls plus up to 8 mutations per generation. Its round (43 normal, 25 unchanged, 31 with rewrites) agrees with the reviewer's own measurements of the same disruption.
- Decision: remaining build time goes to `build/WP11-user-value.md` (challenge first, shipments against the unchanged factory, plain-language change lines, optional three-line round chart, documentation and published results). Feature freeze stays 20:00 CET; documentation until 21:00 CET.
- Open for the team, not for the agent: model category given that planning and review used Claude and Codex outside Nexus (question Q1 to the organizers is still unanswered); five-person usability test on Sunday; Nexus Account ID and two screenshots per builder.

## 2026-12-19 20:18 CET · look at WP11 on the Vercel deployment (reviewer)

- `master` at e1b3ecc: 49 test files, 423 tests green in the reviewer's environment. "continues with mutation candidates when the provider always rejects" passed 5 of 5 runs under two busy loops (2 of 3 failed before the watchdog fix).
- WP11 tasks 0–6 accepted. Round played in live mode from the start panel: central closed 3 min at tick 2495, south closed 1 min by typed command at tick 2785. Normal 43, unchanged controller 18, with rewrites 24. First rewrite 4.3 s after the first disruption; 3 rewrites, all from model proposals. Change lines shown: "switched the backup mine on · trucks take the least crowded route · more trucks on Assembly → Export dock", then "more trucks on Smelter → Parts mill".
- Second `master` suite (`docs/results/2026-12-19T15-37-47-852Z-suite.md`), model + mutations median against mutation-only: 54/51, 57/59, 53/55, 56/55, 51/52, 46/45. With the 18 Dec run: ahead in 5 of 12, level in 1, behind in 6, never by more than 3. Parity on final output stands.
- Four display defects sent as `build/STEER.md` W1–W4: a rewrite after a reopening is timed from the player's last move (72 s shown); text overlap on the committed tray card; HUD and chart legend show different live counts; Rewrites list below the fold at 720 px.
- Feature freeze in force from 20:00 CET. Only W1–W4 and defects found while recording go in.
