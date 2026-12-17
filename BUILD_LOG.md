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
