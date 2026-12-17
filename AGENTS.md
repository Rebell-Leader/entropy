# Agent instructions · ENTROPY

Read `docs/README.md` first. The specification is `docs/04-domain-model.md`, `docs/08-code-controllers.md` and `docs/03-architecture.md`; `08` wins where they differ. Work from the brief you are given in `build/`, one step per session.

## Commands

- `npm run check` — typecheck and tests. Run before finishing any task.
- `npm run dev` — web client. `npm run server` — API server.
- `npm run bench:sim`, `calibrate`, `demo:headless`, `probe`, `exp` — see the briefs.

## Hard rules

1. `src/sim` and `src/search` are pure. No `Date`, `Math.random`, `performance`, `window`, `document`, timers or I/O. Randomness comes from `state.rng` only.
2. World state holds integers, strings, booleans, arrays and plain objects. No floats, classes, Maps, Sets or `undefined`.
3. `src/sim` imports only `src/contracts`. Do not import web, host or server code into `sim` or `search`.
4. Follow the tick order in `docs/04-domain-model.md` §4 exactly. Do not reorder steps.
5. Generated controller source is compiled in exactly one place, `src/hosts/compile.ts`, which only `*.worker.ts` files may import. Never `eval` or `new Function` anywhere else. Never on the main thread. Never on the server. Sandbox rules X1–X11 in `docs/08-code-controllers.md` §5 are requirements, not suggestions.
6. Everything a controller returns is validated and normalized by the engine before use. A controller can only choose `Settings`.
7. The API key is read from the server environment only. Never put it in client code, logs, fixtures or commits.
8. Everything works with no key set, using the fixture provider, and the UI says "fixture".
9. Never fake a result. No hard-coded successes, no weakened baselines, no forecast shown as actual.
10. Do not change a file in `docs/` or `build/`, or scenario numbers outside WP2, to make a test pass. If the spec looks wrong, stop and write the question in `docs/decisions.md`.
11. Do not add a dependency that is not in `docs/05-stack.md` without asking.

## Working method

- Library majors are recent (TypeScript 7, Vite 8, React 19, R3F 9, drei 10, Zod 4, Hono 5). Before using an API, read the package's types or README under `node_modules`. Do not rely on memory.
- Write the test first for sim, search and host code. Each invariant and each sandbox rule is a test.
- Keep functions small and named after the tick step they implement (`stepPower`, `stepMachines`, …).
- Iterate arrays by index in scenario order. Never depend on object key order for behavior.
- Do the step you were given and stop. Report unclear spec points instead of guessing.

## Build log

At the end of every session append to `BUILD_LOG.md`: date and time, builder, work package and step, harness and model shown by Nexus, what was built, what failed and how it was fixed. Facts only. This file is submission evidence.
