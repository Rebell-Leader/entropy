# WP3 · Search and the code pipeline, headless

Goal: in Node, a disruption leads to a validated, better controller being committed.
Spec: `03` §4, `08` §4–§5, `04` §9–§10.

| Step | Do | Acceptance |
|---|---|---|
| 1 | `src/search/rollout.ts`: run a fork H ticks with a given `decide`, return `RolloutSummary`. `rank.ts`. `LocalRolloutHost` for policy controllers. | Summary fields match hand-checked values on the tiny scenario |
| 2 | `src/search/static-check.ts`: rules X2 and X3 (strip comments and strings first). Pure function, returns `{ok}` or `{reason}`. | `banned_word.js` rejected with the word named; good fixtures pass |
| 3 | `src/hosts/compile.ts`: rule X4. Importable only from `*.worker.ts` files; extend the boundary test to enforce that. | Boundary test fails if any other file imports it |
| 4 | `src/hosts/NodeRolloutHost` on `worker_threads`: static check, compile, smoke test X5, double rollout X6, fault budget X8, watchdog X7 in the parent. | `throws.js` → smoke reason; `nondeterministic.js` → determinism; `hangs.js` → timeout within 3.5 s and the host still works afterwards; `bad_output.js` → fault budget |
| 5 | `src/search/mutate.ts`: numeric and structural mutations of a `Policy`. I9 property test. | Random valid policies never break the sim |
| 6 | `src/search/loop.ts`: the state machine in `03` §4 with `Controller` candidates, `Provider` interface, abort on revision change, confirm rollout, `set_controller` commit, log records. Fixture provider returning the fixture sources with a delay. | With the fixture provider: closure → a code controller is committed and its confirm rollout beats the incumbent. A command mid-search aborts it. A stale commit is rejected |
| 7 | `npm run demo:headless`: prints a timeline of one run: closure tick, each candidate with origin, status and forecast, commit tick, exports before and after. | Output is readable and deterministic for a fixed seed |

Out of scope: HTTP, browser workers, prompts.
