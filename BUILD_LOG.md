# Build log

## 2026-12-17 21:58 CET · obi · WP1 step 1

- Harness: OpenCode. Model: Nexus Auto (`nexus-fireworks/auto`).
- Built: `package.json` with the scripts `dev`, `server`, `build`, `typecheck`, `test`, `check`, `bench:sim`, `calibrate`, `demo:headless`, `probe`, `exp`; runtime and dev dependencies pinned to the versions in `docs/05-stack.md` §1–§2 (P1-only `ml-levenberg-marquardt` omitted); `package-lock.json`; `tsconfig.json`; `vite.config.ts`; empty folder layout (`src/contracts`, `src/sim`, `src/scenarios`, `src/search`, `src/hosts`, `src/web`, `server`, `experiments`, `tests`) with `.gitkeep` in empty folders; one trivial Vitest test in `tests/skeleton.test.ts`.
- Failed: `npm run typecheck` failed on `vite.config.ts` because Vite's `defineConfig` does not type the `test` property. Fixed by importing `defineConfig` from `vitest/config`.
- Result: `npm run check` green (typecheck + 1 test).
