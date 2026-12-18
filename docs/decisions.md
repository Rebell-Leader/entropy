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
| Runtime calls visible in Usage | not checked in this probe run | 2026-12-18 |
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
