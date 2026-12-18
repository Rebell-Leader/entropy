# Domain model

> Updated for option A. Controller code, `Obs`, hosts and sandbox rules are in `08-code-controllers.md`; this file already reflects its §3.

All numbers are integers. Time is in ticks (10 ticks = 1 s). Energy is in tenths of a unit. Types below are the specification for `src/contracts` and `src/sim`; write them as Zod schemas where they cross a boundary (Policy, Command, Briefing, Proposal, log records) and as plain TypeScript types elsewhere.

## 1. Vocabulary

| Term | Meaning |
|---|---|
| Scenario | Immutable map and rules data. Shared by the live world and all forks. |
| World state | Everything that changes. One JSON-serializable object. |
| Machine | Mine, smelter, refinery, mill, assembly, dock, backup mine. Has input and output buffers and one port. |
| Lane | A haul relation: item X from machine A's output to machine B's input. Haulers work lanes. |
| Road graph | Nodes and directed edges. Units travel along edges. |
| Crossing | A named pair of bridge edges that can be closed. |
| Policy | The controller's settings: base settings plus conditional rules. The only thing the search changes. |
| Command | A validated change request from the player or the search. |
| Effect | A temporary rule change created by a command. |
| Candidate | A policy under evaluation, with its origin and rollout result. |
| Rollout | A fork advanced H ticks under a candidate policy. |
| Briefing | The observation given to the model. |
| Proposal | The model's answer: diagnosis, policy, expectation. |

## 2. Scenario (static)

```ts
type Item = 'iron_ore' | 'copper_ore' | 'plate' | 'wire' | 'gear' | 'module';
type MachineKind = 'mine' | 'smelter' | 'refinery' | 'mill' | 'assembly' | 'dock';

interface Scenario {
  id: string; version: number;
  grid: { w: number; h: number };                 // rendering only
  nodes: { id: string; x: number; y: number }[];
  edges: EdgeDef[];                               // directed
  crossings: { id: string; edges: string[] }[];   // both directions of a bridge
  machines: MachineDef[];
  belts: { from: string; to: string; item: Item; intervalTicks: number }[];
  lanes: { id: string; item: Item; from: string; to: string }[];
  fleet: { haulers: number; startNode: string; cargoCap: number };
  power: { firm: number; solar: number; batteryCap: number };   // tenths per tick, tenths
  day: { lengthTicks: number; lightTicks: number };
  limits: { maxRules: number; maxConds: number; cooldownTicks: number };
}
interface EdgeDef { id: string; from: string; to: string; lengthTicks: number; capacity: number }
interface MachineDef {
  id: string; kind: MachineKind; node: string;
  inputs: { item: Item; qty: number }[];          // per cycle
  outputs: { item: Item; qty: number }[];
  cycleTicks: number; draw: number;               // tenths per tick while running
  bufferCap: number; serviceTicks: number;        // port load/unload time
  startsEnabled: boolean;                         // false for the backup mine
}
```

### Split River Works, starter data (tune in WP2)

| Machine | Node (x,y) | Cycle | In → Out | Draw |
|---|---|---|---|---|
| mine_iron | (3,5) | 40 | → 2 iron_ore | 2 |
| smelter | (9,5) | 40 | 2 iron_ore → 2 plate | 3 |
| mine_copper | (4,17) | 40 | → 2 copper_ore | 2 |
| refinery | (20,6) | 40 | 2 copper_ore → 2 wire | 3 |
| mill | (22,14) | 40 | 2 plate → 1 gear | 2 |
| assembly | (26,10) | 40 | 1 gear + 2 wire → 1 module | 4 |
| dock | (29,10) | 0 | 1 module → export | 0 |
| mine_backup | (28,19) | 80 | → 2 copper_ore | 5 |

Junction nodes: w_hub (12,10), cw (14,10), ce (17,10), sw (14,21), se (17,21), e_hub (20,10). Crossings: `bridge_central` = cw↔ce, `bridge_south` = sw↔se.

Undirected links (create one edge per direction; `lengthTicks` = Manhattan cells × 2): mine_copper–w_hub, mine_copper–sw, smelter–w_hub, w_hub–cw, w_hub–sw, cw–ce, sw–se, ce–e_hub, e_hub–refinery, e_hub–mill, e_hub–assembly, se–mill, se–mine_backup, mine_backup–mill, refinery–assembly, mill–assembly, assembly–dock.

Belt: mine_iron → smelter, 1 iron_ore per 20 ticks.

| Lane | Item | From → To | Crosses river |
|---|---|---|---|
| cu | copper_ore | mine_copper → refinery | yes |
| pl | plate | smelter → mill | yes |
| wi | wire | refinery → assembly | no |
| ge | gear | mill → assembly | no |
| mo | module | assembly → dock | no |
| bk | copper_ore | mine_backup → refinery | no |

Power: firm 12, solar 10, battery 2,400 tenths, day 1,200 ticks with 800 light. Buffers 12. Cargo 4. Start with 12 haulers, then tune (see `02-analysis.md` R9). Shortest paths in cells: copper 27 via central vs 39 via south; plates 22 vs 36.

## 3. World state

```ts
interface WorldState {
  tick: number;
  revision: number;            // +1 per accepted player command
  rng: number;                 // uint32 xorshift state, advanced only inside tick()
  machines: MachineState[];    // same order as scenario.machines
  units: UnitState[];
  edgeLoad: number[];          // same order as scenario.edges
  crossingOpen: boolean[];     // same order as scenario.crossings
  portBusyUntil: number[];     // per machine
  battery: number;             // tenths
  effects: Effect[];
  pending: PendingCommand[];   // accepted, waiting for their tick
  seenCommandIds: string[];
  controllerId: string;        // which registered controller the host must call
  settings: Settings;          // result of the last decide(), in force until the next
  controllerFaults: number;
  exports: number;
  stats: Stats;
}
interface Buffer { item: Item; stock: number; reserved: number }
interface MachineState {
  enabled: boolean;
  cycle: number;               // -1 idle, else ticks completed
  status: 'running' | 'starved' | 'blocked' | 'unpowered' | 'disabled';
  in: Buffer[]; out: Buffer[]; // reserved = incoming for `in`, outgoing for `out`
}
interface UnitState {
  id: number;
  at: { kind: 'node'; node: string } | { kind: 'edge'; edge: string; t: number; tEnd: number };
  cargo: { item: Item; qty: number } | null;
  job: Job | null;
  wait: number;                // consecutive ticks blocked
}
interface Job {
  lane: string; qty: number;
  phase: 'to_source' | 'loading' | 'to_dest' | 'unloading';
  path: string[];              // remaining edge ids
  busyUntil: number;           // for loading/unloading
}
interface Effect { id: string; kind: string; target: string | null; value: number; untilTick: number }
interface Stats {                                   // reset at rollout start
  exportsByWindow: number[];                        // 100-tick windows
  minBattery: number; stalledUnitTicks: number; energyUsed: number;
  machineTicks: { running: number; starved: number; blocked: number; unpowered: number }[];
  laneTrips: number[]; laneTripTicks: number[];
  crossingPeakQueue: number[];
}
```

## 4. Tick order

`tick(scenario, state, physics, decide)` does exactly this, in this order. `decide: (obs: Obs) => unknown` is supplied by the host; the sim never compiles code.

1. **Commands.** Apply `pending` entries whose tick is due, in acceptance order. Expire effects with `untilTick ≤ tick`. Recompute `crossingOpen`.
2. **Controller.** If `tick % 10 == 0`: build `Obs` (`08` §2), call `decide(obs)`, validate and normalize the result into `state.settings`. A throw or invalid result keeps the old settings and adds one to `controllerFaults`. On other ticks reuse `state.settings`. A `Policy` is run by the built-in `policyController`: base, then each rule whose conditions all hold, in order, later rules overriding.
3. **Power.** Supply = firm + (solar if daylight), each scaled by active `cut_power` effects. Walk machines in effective `powerOrder`. A machine that is mid-cycle or able to start wants `draw`. Grant from supply first, then battery. Not granted → `unpowered` this tick, no progress, inputs untouched. Leftover supply charges the battery up to cap.
4. **Machines.** Powered and mid-cycle: `cycle += 1` (under a `slow_machine` effect only on ticks where `tick % factor == 0`). At `cycleTicks`: add outputs, `cycle = -1`. Idle: start if every input has `stock ≥ qty` and every output has `stock + qty ≤ cap`; consume inputs at start. Otherwise status `starved` or `blocked`. Backup mine is enabled iff effective `backup.enabled` and battery% ≥ `minBatteryPct`. Dock: each module in its input becomes one export immediately.
5. **Belts.** Every `intervalTicks`, move one item if source has unreserved stock and destination has free unreserved space.
6. **Dispatch.** For each unit without a job, in id order, pick a lane (§6). Reserve `qty` at source out and destination in. Plan path to the source.
7. **Movement.** Process units by `wait` descending, then id. On an edge: `t += 1`; at `tEnd` arrive at the edge's end node and decrement `edgeLoad`. At a node with a next edge: enter if `edgeLoad < capacity` and the edge's crossing (if any) is open; set `tEnd` from `lengthTicks` and active slow effects. Otherwise `wait += 1`. Units already on a bridge when it closes finish crossing. A unit is blocked when it is at a node, has a job in phase `to_source` or `to_dest`, is not at that phase's target node, and cannot enter a next edge: the path is empty, the edge is full, or its crossing is closed. A blocked unit gets `wait += 1`. Replan whenever `wait % 20 == 0` and when a crossing changed this tick; a failed replan clears the path, it never keeps a path through a closed crossing. When `wait` reaches 100: in phase `to_source` cancel the job and release its reservations; in phase `to_dest` never cancel, keep the job and its reservation and keep replanning. A unit never holds cargo without a job.
8. **Transfers.** A unit at its job's machine node with the port free starts service: `portBusyUntil = tick + serviceTicks`. When service ends: loading moves `qty` from source out to cargo; unloading moves cargo to destination in. Release the matching reservation. Then plan the next path or clear the job.
9. **Stats.** Update windows, minima, status counters. `tick += 1`.

## 5. Invariants (property tests with fast-check)

| # | Invariant |
|---|---|
| I1 | Every `stock`, `reserved`, `battery`, `edgeLoad` ≥ 0 |
| I2 | Out buffers: `reserved ≤ stock`. In buffers: `stock + reserved ≤ cap`. |
| I3 | `battery ≤ batteryCap`; `edgeLoad[e] ≤ capacity[e]` |
| I4 | Conservation per item: produced − consumed = in buffers + in cargo. Exports equal modules consumed by the dock. |
| I5 | Sum of reservations equals what active jobs hold |
| I6 | Same scenario + same command log ⇒ same hash at every checkpoint, across runs and across Node and browser |
| I7 | `fork(state)` then ticking the fork leaves the parent's hash unchanged |
| I8 | A rejected command changes nothing |
| I9 | Any schema-valid policy (random) runs 1,200 ticks without throwing and keeps I1–I5 |
| I10 | No unit has cargo while `job` is null. After every crossing has been closed and reopened, every loaded unit delivers and exports resume. |

## 6. Policy language (v1)

```ts
interface Settings {
  lanes: { lane: LaneId; weight: number; minUnits: number }[];  // weight 0–10
  powerOrder: MachineId[];
  backup: { enabled: boolean; minBatteryPct: number };          // 0–100
  routing: 'shortest' | 'least_congested';
  avoid: CrossingId[];
}
interface Cond { sensor: SensorId; op: '<' | '<=' | '>' | '>=' | '=='; value: number }
interface Rule { note: string; when: Cond[]; set: Partial<Settings> }   // conds are ANDed
interface Policy { v: 1; name: string; base: Settings; rules: Rule[] }
```

Sensors (flat ids, generated per scenario): `battery_pct`, `is_day`, `idle_units`, `open.<crossing>`, `queue.<crossing>`, `in.<machine>.<item>`, `out.<machine>.<item>`.

Validation, in two steps:

1. Schema (Zod, strict, unknown keys rejected). Ids must exist in the scenario. `rules.length ≤ 6`, `when.length` 1–3, `name` ≤ 40 chars, `note` ≤ 80.
2. Semantic. Sum of `minUnits` ≤ fleet size in base and in every rule's result. No duplicate lanes or machines in a list.

Normalization after validation: lanes missing from `base` get weight 5, minUnits 0. Machines missing from `powerOrder` are appended in scenario order. `set.lanes` overrides per lane, other fields replace whole. Canonical JSON of the normalized policy is its identity for deduplication.

Dispatch rule (§4 step 6): a lane is eligible if `qty = min(cargoCap, out.stock − out.reserved, cap − in.stock − in.reserved) ≥ 1` and weight > 0. First serve the eligible lane with the largest positive `minUnits − unitsOnLane`. Otherwise pick the largest `weight × 100 × qty / cargoCap − travelTicks(unit → source)`. Ties by scenario lane order.

Routing: Dijkstra over open edges. Cost = `lengthTicks`, plus `edgeLoad × 10` when routing is `least_congested`, plus 1,000 for edges of crossings in `avoid`.

A policy is data interpreted by this fixed dispatcher. A code controller only chooses `Settings`; it cannot move units, create items or touch state (`08` §5).

## 7. Commands

```ts
type PlayerCommand =
  | { kind: 'close_crossing'; target: CrossingId; durationTicks: number }          // 100–1,800
  | { kind: 'cut_power'; source: 'solar' | 'firm'; pct: number; durationTicks: number } // pct removed 10–100
  | { kind: 'slow_machine'; target: MachineId; factor: number; durationTicks: number }  // 2–4
  | { kind: 'slow_loaded_units'; factor: number; durationTicks: number }                // 2–4
  | { kind: 'add_units'; count: number };                                               // 1–6, permanent
type SystemCommand = { kind: 'set_controller'; controllerId: string; candidateId: string };
interface Envelope { id: string; expectedRevision: number | null; cmd: PlayerCommand | SystemCommand }
type CommandResult =
  | { ok: true; effectiveTick: number; revision: number }
  | { ok: false; reason: 'duplicate_id' | 'stale_revision' | 'invalid_target' | 'out_of_bounds' | 'cooldown' };
```

- `applyCommand` validates, then appends to `pending` with `effectiveTick = tick + 1`. It never mutates the world directly.
- `set_controller` must carry `expectedRevision`. A mismatch is `stale_revision`. It does not bump `revision`. The controller must have been registered with the host first.
- Player commands bump `revision`, which aborts a running search.
- Each preset in the UI has a constructive sibling (`add_units`, or reopening by letting the effect expire).

## 8. Physics seam

```ts
interface Physics { aetherite: { k: number; t0: number; sigma: number } | null }
```

P0 passes `{ aetherite: null }` everywhere. In P1 the live world gets the true parameters and rollouts get the fitted estimate, so forks cannot reveal the hidden law (ENTROPY §05).

## 9. Search and model types

```ts
interface RolloutSummary {
  exports: number; exportsByWindow: number[];
  minBatteryPct: number; stalledUnitTicks: number; energyPerExport: number;
  machines: { id: MachineId; runningPct: number; starvedPct: number; blockedPct: number; unpoweredPct: number }[];
  lanes: { id: LaneId; trips: number; avgTripTicks: number }[];
  crossings: { id: CrossingId; peakQueue: number }[];
  finalHash: string;
}
interface Candidate {
  id: string; generation: number;
  origin: 'incumbent' | 'heuristic' | 'mutation' | 'model';
  parentId: string | null;
  controller: Controller;      // { kind: 'policy'; policy } | { kind: 'code'; code }
  faults: number;
  status: 'pending' | 'invalid' | 'evaluated' | 'winner' | 'worse' | 'tie' | 'stale';
  invalidReason: string | null;
  rollout: RolloutSummary | null;
  diagnosis: string | null; expect: string | null;
  call: { model: string; ttftMs: number; latencyMs: number; promptTokens: number; cachedTokens: number; completionTokens: number } | null;
}
interface Briefing {
  scenarioId: string; tick: number; horizonTicks: number;
  activeEffects: { kind: string; target: string | null; remainingTicks: number }[];
  sensors: Record<SensorId, number>;
  referenceExports: number;                              // undisturbed, same horizon
  incumbent: { controller: Controller; rollout: RolloutSummary };
  best: { controller: Controller; rollout: RolloutSummary } | null;
  rejected: { name: string; reason: string }[];          // last 3
}
interface Proposal { code: string; diagnosis: string; expect: string }   // diagnosis ≤ 200 chars, expect ≤ 120
interface ProposeResult { proposals: Proposal[]; provider: string; model: string; ttftMs: number; latencyMs: number; usage: { prompt: number; cached: number; completion: number } }
```

The static catalog (lanes, machines, crossings, travel times, recipe table, sensor list, policy reference) goes in the system prompt, not in the Briefing.

## 10. Run log (JSON lines)

| Record | Fields |
|---|---|
| `run.start` | scenarioId, scenarioVersion, engineVersion, seed, provider |
| `command` | tick, envelope, result |
| `search.generation` | tick, generation, candidate ids |
| `candidate` | full Candidate |
| `controller.register` | id, controller |
| `controller.commit` | tick, candidateId, controllerId, forecastExports |
| `controller.reverted` | tick, fromId, toId, reason |
| `checkpoint` | tick, hash, exports |
| `forecast.actual` | candidateId, forecastExports, actualExports |

Replay needs `run.start`, `controller.register`, accepted `command` records and `checkpoint`.
