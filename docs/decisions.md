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
