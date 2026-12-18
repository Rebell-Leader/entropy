# WP10 · Dispatch-level control (optional, gated)

Why: in the generality suite, mutation search over settings matched the model in 4 of 6 disruptions (docs/decisions.md, 2026-12-18 13:19). A controller can only choose a handful of settings, so search reaches the same ceiling. This package lets code decide which lane each idle hauler takes, which settings cannot express. It touches the sim core: do it on a branch, tests first, and merge only after the gate.
Time box: 2 hours plus one suite run.

Contract (extends docs/08 §2):

```js
function decide(obs) { ... }            // unchanged, still required
function assign(unit, options, obs) {   // optional second top-level function
  // unit:    { id, node }
  // options: [{ lane, qty, toSourceTicks, tripTicks, sourceStock, destFree, unitsOnLane }]
  //          only lanes that are eligible for this unit right now, in scenario order
  // return one of options[i].lane, or null to use the built-in rule
}
```

| Step | Do | Acceptance |
|---|---|---|
| 1 | Static check X2: allow exactly `decide(obs)` and optionally `assign(unit, options, obs)` at top level, nothing else. Compile returns both. Hosts pass an optional `assign` next to `decide`. | Fixtures: source with both functions passes; a third top-level function is rejected |
| 2 | Tick step 6. For each idle unit, build the eligible options exactly as the built-in rule does. If an `assign` function is present, call it with frozen arguments. A returned lane that is in the options is used, with the option's `qty`. `null` uses the built-in rule. Anything else, or a throw, counts one controller fault and uses the built-in rule. `obs` for these calls is built at most once per tick. Policy controllers never have `assign`. | Unit tests for each branch. Invariants I1–I10 hold with a random valid `assign` (property test). Same hashes as before for every controller without `assign` |
| 3 | Sandbox. `assign` goes through the same rules X3–X8; the smoke test also calls `assign` on the snapshot's idle units; the fault budget counts `assign` faults against `assign` calls. Watchdog unchanged. | New bad fixture: `assign` that returns a lane not in the options is rejected by the fault budget |
| 4 | Prompt. System message documents `assign` and adds one example fixture (`server/fixtures/controllers/dispatch_example.js`) that picks the option with the highest `qty / (toSourceTicks + tripTicks)` and avoids lanes with `unitsOnLane` above a threshold. Variant 3 becomes "write an assign function as well". | Prompt snapshot test updated |
| 5 | `bench:sim` again: ms per 1,200 ticks with the example `assign`. | Recorded. If above 40 ms, cache `tripTicks` per lane per tick |
| 6 | Gate. Run `npm run exp -- --suite` with the new prompt. Record the table next to the 13:19 one. | Decision by the reviewer and Airat: if the model arm is at least 2 exports above mutation-only in 4 of 6 disruptions, merge and say so in the README with both tables. If not, merge only if nothing regressed, keep the prompt variant off in the page, and make no claim |

Out of scope: per-unit routing choices, new sensors, changes to scoring.
