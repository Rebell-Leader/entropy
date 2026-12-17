# WP1 · Skeleton, contracts, sim core

Goal: a deterministic simulation that passes the invariant tests, with no UI and no model.
Spec: `docs/04-domain-model.md` §2–§7 as amended by `docs/08-code-controllers.md` §2–§4.

| Step | Do | Acceptance |
|---|---|---|
| 1 | Create the package: `package.json` with the scripts from `build/README.md`, TypeScript, Vite, Vitest, dependencies from `docs/05-stack.md` §1–§2 only. Empty folders per layout. One trivial test. | `npm run check` green |
| 2 | `src/contracts`: every type in `04` §2, §3, §6, §7, §9 and `08` §2–§4 as TypeScript types; Zod schemas for `Settings`, `Policy`, `PlayerCommand`, `Envelope`, `Controller`, `Proposal`. | Schema tests: valid and invalid samples for each |
| 3 | `src/sim`: `createWorld(scenario, seed)`, `fork`, `hash`, xorshift in `state.rng`. `src/scenarios/tiny.ts`: 1 mine, 1 smelter, 1 dock-like sink, 4 nodes, 1 crossing, 2 haulers. | I6 and I7 on the tiny scenario with a no-op tick |
| 4 | Tick steps 1, 3, 4, 5: commands and effects, power, machines, belts. One function per step. | Unit tests per step. I1, I3 hold over 2,000 ticks |
| 5 | Tick steps 6, 7, 8: dispatcher, Dijkstra router, movement with edge capacity and crossings, port service, transfers, reservations. | Items reach the sink. I2, I4, I5 hold. Closing the crossing stops new entries and lets occupants finish |
| 6 | Tick step 2 per `08` §3: `observe`, the `decide` hook every 10 ticks, validation, normalization, fault counting, `policyController`. | A throwing `decide` leaves settings unchanged and counts a fault. Same policy as object and through `policyController` gives the same hashes |
| 7 | Step 9 stats, `applyCommand` with all rejection reasons, property tests I1–I8 with fast-check, import-boundary test (`03` §2), `bench:sim`. | All invariants green. `bench:sim` prints ms per 1,200 ticks |
| 8 | `src/hosts/LocalSimHost` implementing `SimHost` with a fixed 100 ms timestep and a manual `step()` for tests. | Host test: command accepted, state callbacks arrive in tick order |

Out of scope: Split River data, search, workers, anything in `src/web` or `server`.
