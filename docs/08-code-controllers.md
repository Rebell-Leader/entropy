# Option A · code controllers

Decided 2026-12-17. This file is authoritative where it conflicts with `03`, `04` and `07`. The clean build order is in `06-build-plan.md`.

## 1. What changed and why

The event's speed claim is about building: coding agents routed through Nexus. Runtime inference speed is not a judging criterion (`01-rules.md`). So the runtime AI does the same kind of work the event is about. After a disruption, the model writes a new controller function for the factory. The function is tested in forked futures and hot-swapped if it wins.

| ID | Decision | Supersedes |
|---|---|---|
| D18 | A controller is either a `Policy` (JSON, `04` §6) or JavaScript source defining `decide(obs)`. Both return `Settings`. The engine validates every return value. | D3 as the only policy form |
| D19 | Generated code is compiled and run only inside dedicated workers. Never on the main thread, never on the server. The live world therefore also runs in a worker. | `03` §3 "main thread in slices", ENTROPY "never execute model text" |
| D20 | The model returns JavaScript in one fenced block, not schema-constrained JSON. | `03` §5 request shape |
| D21 | Runtime model id is `auto` (Nexus Auto) on the Nexus API key. No standard-vs-Ultra-fast race. The UI shows time-to-fix and the model that served each candidate. | `07` S1, S4, S7; `03` §10 |
| D22 | Policy mutations and the hand-written heuristic stay as baselines and as the fallback when generated code fails. | — |

Unchanged: sim rules, tick order steps 1 and 3–9, scenario, commands for the player, rollouts, ranking, confirm-then-commit, run log, fixture mode, UI layout.

## 2. Controller contract

```js
// Plain JavaScript. One top-level function. No imports, no other top-level statements with side effects.
function decide(obs) {
  // return a Settings object, or a partial one
  return { backup: { enabled: obs.batteryPct > 50, minBatteryPct: 35 } };
}
```

- Called every 10 ticks (when `tick % 10 == 0`). The result is cached in `state.settings` until the next call.
- Must be a pure function of `obs`. Same `obs` in, same result out.
- A partial result is merged over the scenario's default settings, then normalized (`04` §6).
- A throw, a non-object, or a result that fails validation is a fault: `state.controllerFaults += 1` and the previous `state.settings` stay in force.
- A `Policy` runs through the same path: `policyController(policy)` is a built-in `decide`.

```ts
interface Obs {                       // built by observe(scenario, state); deep-frozen; keys in scenario order
  tick: number; isDay: boolean; ticksToDusk: number; ticksToDawn: number;
  batteryPct: number; fleet: number; idleUnits: number;
  crossings: Record<CrossingId, { open: boolean; queue: number; reopensIn: number }>;   // reopensIn 0 when open
  machines: Record<MachineId, { status: string; enabled: boolean; in: Record<string, number>; out: Record<string, number> }>;
  lanes: Record<LaneId, { units: number; ready: number; travelTicks: number }>;         // ready = eligible qty now
  effects: { kind: string; target: string | null; remainingTicks: number }[];
  last: Settings;                     // what was in force until now
}
```

`Obs` is the whole information boundary. It never contains seeds, hidden physics, future commands or scores.

## 3. Changes to the domain model

| Where in `04` | Now |
|---|---|
| §3 `WorldState` | Replace `policy`, `policyId` with `controllerId: string; settings: Settings; controllerFaults: number`. |
| §4 tick signature | `tick(scenario, state, physics, decide)`. `decide: (obs: Obs) => unknown` is supplied by the host for `state.controllerId`. |
| §4 step 2 | If `tick % 10 == 0`: build `Obs`, call `decide`, validate, normalize, store in `state.settings` or count a fault. Other ticks reuse `state.settings`. |
| §7 `SystemCommand` | `{ kind: 'set_controller'; controllerId: string; candidateId: string }`. Applied in step 1 by setting `state.controllerId` and resetting `controllerFaults`. Still needs `expectedRevision`. |
| §9 `Candidate` | `policy: Policy` becomes `controller: Controller`, with `type Controller = { kind: 'policy'; policy: Policy } \| { kind: 'code'; code: string }`. Add `faults: number`. |
| §9 `Proposal` | `{ code: string; diagnosis: string; expect: string }`. |
| §10 run log | Add `controller.register { id, controller }`. `policy.commit` becomes `controller.commit`. |

The sim itself never compiles code. It only calls the `decide` function it is given.

## 4. Hosts

```ts
interface SimHost {                                    // one live world
  start(init: { scenarioId: string; seed: number; snapshot: WorldState | null }): Promise<void>;
  register(id: string, controller: Controller): Promise<{ ok: boolean; reason: string | null }>;
  command(env: Envelope): Promise<CommandResult>;
  onState(cb: (s: WorldState) => void): () => void;    // every tick
  snapshot(): Promise<WorldState>;
  setSpeed(x: 0 | 1 | 2 | 4): void;
  dispose(): void;
}
interface RolloutHost {                                // stateless evaluator
  evaluate(req: { snapshot: WorldState; controller: Controller; horizon: number }): Promise<RolloutOutcome>;
  dispose(): void;
}
type RolloutOutcome = { ok: true; summary: RolloutSummary; faults: number } | { ok: false; reason: string };
```

| Implementation | Where | Runs code controllers | Built in |
|---|---|---|---|
| `LocalSimHost`, `LocalRolloutHost` | same thread | no, policy controllers only | WP1, WP3 |
| `NodeRolloutHost` | `worker_threads` | yes | WP3 |
| `WorkerSimHost`, `WorkerRolloutHost` | browser Web Workers | yes | WP5 |

The UI and the search loop depend only on the two interfaces.

## 5. Sandbox rules

Threat model: the code comes from our own model call and runs in the same visitor's browser tab. The aim is to keep the game correct and responsive, and to keep generated code away from the page, the network and the server. It is not a boundary against a hostile author, so controller source is never loaded from a URL, a share link or another user.

| # | Rule |
|---|---|
| X1 | Source enters only from `/api/propose` responses, bundled fixtures and the local run log. |
| X2 | Length ≤ 8,000 characters. Exactly one `function decide(obs)`. |
| X3 | Strip comments and string literals first. Then reject if the rest contains any of these as a word: `eval Function constructor prototype __proto__ import require globalThis self window document fetch XMLHttpRequest WebSocket Worker postMessage setTimeout setInterval Date performance crypto random async await while do new this`. The prompt lists the same bans. |
| X4 | Compile only inside a worker: `new Function(...shadowNames, '"use strict";' + source + ';return decide;')` called with `undefined` for every shadowed global and a frozen `Math` without `random`. Before compiling, the worker sets `Function.prototype.constructor` to `undefined`. |
| X5 | Smoke test: 20 `decide` calls on observations from the snapshot. Any throw or invalid result rejects the candidate with the message. |
| X6 | Determinism: every code candidate is rolled out twice from the same snapshot. Different final hashes reject it. |
| X7 | Watchdog: the caller terminates a rollout worker that has not answered within 3 s and rejects the candidate as `timeout`. |
| X8 | Fault budget: more than 2% faulty `decide` calls in a rollout rejects the candidate. |
| X9 | Live safety: a controller is committed only after it passed X5–X8 and the confirm rollout. If the live worker posts no state for 1 s while running, the page terminates it, restarts from the last received state with the previous controller, and logs `controller.reverted`. |
| X10 | The server never evaluates controller source. Node runs it only in `worker_threads`, for tests and experiments on a developer machine. |
| X11 | Production: serve the worker scripts with `Content-Security-Policy: connect-src 'none'` (WP6). |

## 6. Model call

| Item | Value |
|---|---|
| Endpoint | `POST https://api.fireworks.ai/inference/v1/chat/completions` [P1] |
| Model | `auto`. With no Anthropic/OpenAI credential on the account or request it routes to Fireworks open models [P1]. |
| Served model | Response field `model` names the model that handled the turn [P1][P2]. Store it on the candidate. |
| Format | No `response_format`. `stream: true` to measure time to first token. `temperature` 0.8, `max_tokens` 2,500. |
| Parallelism | K = 3 calls per generation, each with a different instruction variant. Fall back to 1 if the key is throttled. |
| Generations | Up to G = 3, parent = best valid code candidate so far. |

System message (stable, identical across calls): factory rules in 15 lines, recipe and lane tables, travel times, the `Obs` and `Settings` types, the banned-word list, the output format, two example controllers (default and congestion-aware heuristic from `server/fixtures/controllers/`).

User message: `Briefing` JSON (`04` §9), parent source, the reasons the last rejected candidates failed, and one variant line:

1. "Improve the parent for the current disruption."
2. "Fix the single worst bottleneck in the diagnostics."
3. "Try a different approach from the parent."

Required output: one ```` ```js ```` block. First two lines inside it are `// DIAGNOSIS: …` (≤ 200 chars) and `// EXPECT: …` (≤ 120 chars). Extraction takes the first fenced block; anything else is ignored. No block → rejected as `no_code`.

`/api/command` (player text → `Command`) asks for bare JSON, parses it with Zod, and retries once on failure. It does not depend on `response_format` because that is unverified on `auto`.

## 7. Fixtures (written in WP2, used everywhere)

`server/fixtures/controllers/`: `default.js`, `congestion.js`, `backup_guard.js` (good), and `throws.js`, `hangs.js`, `nondeterministic.js`, `bad_output.js`, `banned_word.js` (each must be rejected by the matching rule X3–X8).

## Sources

- P1 https://docs.fireworks.ai/ecosystem/firerouter/quickstart
- P2 https://docs.fireworks.ai/nexus/auto
