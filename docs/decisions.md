# Decisions and measurements

Dated entries. Facts and numbers only.

## WP0 results (fill in)

| Item | Result | Date |
|---|---|---|
| Model category | | |
| `auto` on the runtime key: status, served model | | |
| Time to first token / tokens per second | | |
| Three parallel calls | | |
| Explicit Ultra-fast id | | |
| Runtime calls visible in Usage | | |
| Organizer answers Q1–Q4 | | |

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
