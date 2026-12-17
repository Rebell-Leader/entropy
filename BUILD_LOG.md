# Build log

## 2026-12-17 21:58 CET · obi · WP1 step 1

- Harness: OpenCode. Model: Nexus Auto (`nexus-fireworks/auto`).
- Built: `package.json` with the scripts `dev`, `server`, `build`, `typecheck`, `test`, `check`, `bench:sim`, `calibrate`, `demo:headless`, `probe`, `exp`; runtime and dev dependencies pinned to the versions in `docs/05-stack.md` §1–§2 (P1-only `ml-levenberg-marquardt` omitted); `package-lock.json`; `tsconfig.json`; `vite.config.ts`; empty folder layout (`src/contracts`, `src/sim`, `src/scenarios`, `src/search`, `src/hosts`, `src/web`, `server`, `experiments`, `tests`) with `.gitkeep` in empty folders; one trivial Vitest test in `tests/skeleton.test.ts`.
- Failed: `npm run typecheck` failed on `vite.config.ts` because Vite's `defineConfig` does not type the `test` property. Fixed by importing `defineConfig` from `vitest/config`.
- Result: `npm run check` green (typecheck + 1 test).

## 2026-12-17 22:07 CET · obi · WP1 step 2

- Harness: OpenCode. Model: Nexus Auto (`nexus-fireworks/auto`).
- Built: `src/contracts/` split into `scenario.ts` (04 §2), `policy.ts` (04 §6), `commands.ts` (04 §7), `world.ts` (04 §3 plus `Physics` from 04 §8), `controller.ts` (08 §2–§3 `Obs`, `Controller`, `Decide`), `search.ts` (04 §9), `host.ts` (08 §4 `SimHost`, `RolloutHost`, `RolloutOutcome`), `schemas.ts` (strict Zod 4 schemas for `Settings`, `Policy`, `PlayerCommand`, `Envelope`, `Controller`, `Proposal`), and `index.ts` re-exporting them. Added `tests/contracts.test.ts` with valid and invalid samples for all six schemas (64 tests). Removed `src/contracts/.gitkeep`.
- Spec gaps noted: `PendingCommand` is referenced in `WorldState` but never defined; typed as `{ envelope: Envelope; effectiveTick: number }`. `durationTicks` bounds are only given for `close_crossing` (100–1,800); other duration-bearing commands use positive integers in the schema. `Controller` code length ≤ 8,000 is left to the X2 static check, not the schema.
- Failed: nothing failed; `npm run check` green on first run (typecheck + 65 tests).

## 2026-12-17 22:11 CET · obi · WP1 step 3

- Harness: OpenCode. Model: Nexus Auto (`nexus-fireworks/auto`).
- Built: `src/sim/rng.ts` (`xorshift32`, `normalizeSeed`: seed 0 falls back to 0x9e3779b9), `src/sim/hash.ts` (`hash(state)` = FNV-1a 32-bit over a canonical JSON stringification with sorted object keys, per `03` §2 and the AGENTS no-key-order rule), `src/sim/world.ts` (`createWorld(scenario, seed)`, `fork` via `structuredClone`, `defaultSettings`), `src/sim/tick.ts` (no-op tick skeleton with the final `tick(scenario, state, physics, decide)` signature from `08` §3; only advances `state.tick`), `src/sim/index.ts`, `src/scenarios/tiny.ts` (mine/smelter/dock on 4 nodes n_mine–n_west–n_east–n_dock, one belt, one `plate` lane over crossing `bridge_tiny`, 2 haulers at n_east, day 200/120, firm 6/solar 4/battery 600). Removed `src/sim/.gitkeep`, `src/scenarios/.gitkeep`.
- Tests first: `tests/sim-core.test.ts` (xorshift goldens 1→270369→67634689→2647435461→307599695, uint32 range, bijection, seed normalization; createWorld fields, stats, default settings, I1/I3 at creation, seed determinism; hash stability, format, sensitivity, key-order independence; fork equality/independence; I7 fork-then-tick leaves parent hash; I6 same seed/checkpoint hashes across two independent runs, different seeds differ; no-op tick contract), `tests/tiny-scenario.test.ts` (shape, referential integrity, unique ids, bidirectional edges, bridge pairing, lane recipe fit). 25 new tests, 90 total.
- Spec gaps noted (not in docs/decisions.md, none blocking): initial `battery` is unspecified — chosen full (`batteryCap`); initial machine `status` has no idle value — chosen `starved` for enabled machines (`disabled` for the backup mine) since buffers start empty; initial `controllerId` chosen `'default'`; default `backup` settings chosen `{ enabled: false, minBatteryPct: 0 }`; `stats.exportsByWindow` initialized to `[0]`; `03` §2 says `hash` uses `JSON.stringify(state)` with fixed key order, implemented with sorted keys instead to satisfy the AGENTS no-key-order rule.
- Failed: `npm run typecheck` first failed on `newUnits` widening `at.kind` to `string` (fixed with an explicit `UnitState[]` annotation) and on `noUncheckedIndexedAccess` in `tests/tiny-scenario.test.ts` (fixed with a null guard); one test expectation was wrong (`normalizeSeed(0.5)` maps through the 0 fallback). After fixes: `npm run check` green (typecheck + 90 tests).

