# WP2 · Scenario, calibration, fixture controllers

Goal: Split River Works behaves as an entangled factory, proven by numbers.
Spec: `04` §2 starter data, `02-analysis.md` R9, `08` §7.

| Step | Do | Acceptance |
|---|---|---|
| 1 | `src/scenarios/split-river.ts` from the starter tables. Warm-start builder: run 2,400 ticks under default settings and return that state. | World exports modules. Hash of the warm state is stable |
| 2 | `server/fixtures/controllers/default.js`, `congestion.js`, `backup_guard.js` following the contract in `08` §2. Plain JavaScript, no banned words. | Each runs 2,400 ticks with zero faults |
| 3 | The five bad fixtures from `08` §7. | Files exist; they are exercised in WP3 |
| 4 | `npm run calibrate`: prints exports per 600 ticks, minimum battery, and per-lane trips for: undisturbed, central bridge closed 600 ticks, backup always on, +6 haulers, each under `default` and `congestion`. | Table prints |
| 5 | Tune fleet size, `serviceTicks`, bridge `capacity`, bridge `lengthTicks` until the targets hold. Record the final values and the table in `docs/decisions.md`. | Targets below |

Targets:
1. Undisturbed: ≥ 10 exports per 600 ticks; battery never empty over 2 days.
2. Central bridge closed 600 ticks under `default`: exports over the next 1,200 ticks drop ≥ 30%.
3. Some fixture controller recovers at least half of that loss.
4. Backup mine on all night empties the battery; `backup_guard` does not.
5. +6 haulers under `default` raises exports by less than 10%.
6. Power matters: over 4,800 undisturbed ticks, backup always on exports at least 10% less than `backup_guard`. Knobs: `power.firm`, `power.batteryCap`, the backup mine's `draw`. Two tuning attempts; if 1–5 cannot be kept, record the result and move on.

Rule: change scenario numbers only in this WP, and only to meet the targets. Never change sim rules here.
