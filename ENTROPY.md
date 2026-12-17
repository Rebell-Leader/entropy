# ENTROPY
*You create chaos. AI evolves order.*

**Game design and engineering handoff  /  v0.1  /  15 December 2026**

Fireworks Ultra-fast Buildathon · Browser and Meta Quest 3 · Working title

## 01   The game in one minute

You lean over a miniature factory, point at its busiest bridge and say, “Close this crossing.” Robots queue at the river. A refinery runs out of copper. The grid begins draining its last battery. Three small copies of the factory appear beside it. In one, the robots take a detour. In another, production moves east. In the third, a scout finds a power source nobody understood. Which future should the factory adopt?

ENTROPY lets a player change the conditions of a running industrial world. AI proposes strategies, tests them in accelerated copies and deploys a better policy when the evidence supports it. The player can watch the consequences, challenge the result and rewind to compare alternatives.

### What the team wants to build

- A carefully authored factory with interacting production chains, congestion, energy constraints and genuine opportunities for invention.
- A complete desktop experience plus a tabletop VR view on the team’s Quest 3. Voice and pointing give the player direct control.
- Autonomous explorers that encounter unknowns, generate experiments and use their discoveries. Start with one understandable hidden law.
- A measurable answer to one question. Does faster generation let a factory adapt before the next disruption?

### Scope and status

This is a proposed design for a new build. No implementation, headset test, model entitlement or performance result is implied. The concept above reflects the team’s direction. Specific game numbers, stack, level layout and quality gates below are starting choices for playtesting.

**First playable milestone** — Run one deterministic factory, close a bridge, compare two scripted responses from the same snapshot and show their different outcomes. Then replace one response with a live model proposal.

**Reading guide** — §§02–05 cover play and world rules. §§06–09 define AI, engineering and XR. §§10–12 cover evidence, delivery and submission. §13 is the starting brief for the new project.

## 02   Player experience and stakes

### The round

The desktop judge should be able to play without an account, microphone, headset or API key. Start on a busy scene with one invitation, “Pick something to disrupt.” Offer three clickable interventions before asking anyone to write a prompt.

| Time | What the player sees and does |
|---|---|
| 0–10 s | Follow a glowing shipment from the mine to the export dock. See the production target and current output. |
| 10–25 s | Select the central bridge. Preview the closure and confirm. The queue grows and an output forecast falls. |
| 25–45 s | Watch candidate futures branch from one snapshot. Inspect one change in each and compare predicted deliveries. |
| 45–75 s | See the winning policy applied to the live factory. Compare actual production with the forecast. |
| 75–120 s | Introduce a useful anomaly. Watch a scout sample it and a lab test it. Try a second disruption or replay. |

Timings describe the intended experience. A pending simulation stays visible if inference takes longer. Never manufacture a successful result to meet the timeline.

### Three modes, one engine

**Evolution** starts with a functioning but inefficient factory. The player chooses an objective and observes successive policy changes. Allow a fork from any recorded decision. Start with deliveries as the sole objective and expose efficiency or resilience later.

**Chaos** gives a human three interventions over 180 seconds, with a 20-second cooldown. Trigger a loss only if rolling output stays below 40% of the reference for 45 continuous seconds after warm-up. Exclude impossible commands from scored play. Free play allows irreversible experiments with a reset button.

**Discovery** hides one rule from the AI. A player can privately set the rule, watch evidence accumulate and reveal the true curve after the agent predicts unseen measurements. The same discovery can be enabled in Chaos.

### A good intervention changes the solution

Closing a bridge makes a detour attractive. Making loaded robots expensive can make unloading near the mine preferable. Providing an unknown mineral creates an opportunity to power a remote line. Include one constructive choice beside every destructive choice. Preserve player agency by letting the player inspect, reject or pin a strategy in free play.

## 03   The first level · Split River Works

Build one readable diorama. A north–south river divides the mines from the factory. A short central crossing attracts traffic. A long southern route provides redundancy. An eastern reserve makes reallocation viable. A northern research island gives scouts a purpose.

### Authoring specification

Use a 32 × 24 grid with origin at the northwest corner. Coordinates mark walkable service ports. Put buildings beside their ports. Reserve crossing cells before placing scenery.

| Location | Function and dependency |
|---|---|
| West · (3,5), (4,17) | Iron and copper mines feed separate buffers. A short belt moves iron to a west smelter at (9,5). |
| River · x = 15–16 | Water spans all rows. Crossings at y = 10 and 21 connect banks. The northern crossing is the default target. |
| East · (20,6), (22,14) | A copper refinery supplies wire. A parts mill converts plates into gears. Both compete for grid power. |
| East · (26,10), (29,10) | Assembly combines wire and gears. Only accepted modules at the export dock score. |
| Southeast · (24,20) | Solar array and battery. A low-rate backup copper source at (28,19) costs extra energy. |
| North · (11,2), (20,2) | A scout surveys a crystal deposit. Samples must travel to a lab on the east bank. |

### Why the scene is entangled

1. A bridge closure delays copper. The refinery idles, wire buffers empty and assembly stalls even if the mill has abundant gears.
2. Enabling eastern copper avoids the detour but can drain the battery before nightfall. A policy that wins a short rollout may fail over a full day.
3. Moving all robots to copper starves iron. Reserving one scout can unlock an alternative power source, but initially costs transport capacity.
4. Adding robots can worsen congestion. Extra capacity only helps if routes, charging and queues are coordinated.

**Start small.** Use 12 haulers, one scout, one belt and fixed production slots. Scale toward 30–100 moving units after profiling. Use a reserved pad for a second machine instead of free-form building placement. Keep an authored snapshot with stable production, charged batteries and several deliveries in flight.

## 04   Simulation contract

Use one authoritative, headless TypeScript simulation. The renderer interpolates between states. Advance at 10 logical ticks per second in live mode and as fast as possible in evaluation. All figures below are proposed tuning values.

### Starter economy

| Machine | Inputs → outputs per completed cycle | Cycle / draw |
|---|---|---|
| Iron or copper mine | Deposit → 2 ore | 4 s / 2 power |
| Smelter | 2 iron ore → 2 plates | 4 s / 3 power |
| Refinery | 2 copper ore → 2 wire | 4 s / 3 power |
| Mill | 2 plates → 1 gear | 4 s / 2 power |
| Assembly | 1 gear + 2 wire → 1 module | 4 s / 4 power |
| Backup mine | Reserve → 2 copper ore | 8 s / 5 power |
| Dock | 1 delivered module → 1 recorded export | Immediate |

Begin with 12-unit buffers, four cargo units per hauler and four cells per second. A 120-second day has 80 seconds of light. Supply 12 firm power plus 10 solar in daylight. Store up to 240 energy units. Deduct power × elapsed seconds using integer tenths. Tune with full-day rollouts. The main chain’s ideal ceiling is 15 exports per minute before transport and power losses.

### Fixed tick order

1. Apply validated events and policy commits in sequence order. Expire temporary effects and update daylight.
2. Compute supply. Allocate power by policy priority and stable machine ID. Pause unpowered cycles without consuming their inputs twice.
3. Reserve inputs and output capacity at cycle start. Complete cycles and release outputs. Advance belts only into free slots.
4. Assign jobs from available stock and unreserved destination space. Propose moves on a four-neighbor grid. Resolve conflicts by waiting age, then unit ID. Reject swaps and blocked edges. Reroute stalled units.
5. Transfer cargo, count deliveries once, update sensors and append events. Produce a state checksum at snapshot boundaries.

### Invariants and edge cases

No negative inventory, duplicated cargo, battery overflow or double-counted exports. Close a crossing to new entrants and let occupants exit. Reserve a one-way passage until clear. If blocked indefinitely, mark a stalled job and release its reservation safely. A full buffer creates backpressure. No model can modify the clock, invent resources, bypass travel or write scores.

## 05   Commands, discovery and information boundaries

### One command path for every input device

Mouse, controller and voice all create an intent bound to a selected entity and world revision. Resolve “this” when the player starts speaking. Preview scope, cost and duration. Confirm large changes. An ambiguous command asks for a target. Unsupported commands show the closest available choices.

```json
{
  "id": "evt-042", "expectedRevision": 7,
  "kind": "close_crossing", "target": "bridge-central",
  "durationTicks": 600
}
```

The server checks permissions, event ID, revision, valid targets, bounds and cooldown. It assigns the effective tick, records the event and increments the revision. The same ID cannot charge the player twice. Keep five initial verbs covering bridge closure, power reduction, demand surge, backup activation and introduction of a hidden material.

### A discovery that matters

The player privately chooses the properties of Aetherite. The simulator alone knows power output P = k × L × exp(−(T − T₀)² / (2σ²)). Light L ranges from 0 to 1. Temperature T is in simulated degrees. A starter fixture uses k = 8, T₀ = 35 and σ = 10. These are fictional game parameters.

1. An explorer visits the deposit and delivers a sample. The lab records only controlled temperature, light and measured power.
2. The scientist proposes competing families such as constant, linear, light-only and peaked response. A numeric fitter estimates parameters. The next experiment targets disagreement among plausible models.
3. Allow eight measurements. Hold out four independent settings. Accept a predictive model if mean absolute error divided by the instrument range is at most 10% on those settings. Label uncertainty and permit an inconclusive outcome.
4. The engineer selects an operating setting and powers a real grid load using the simulator’s true response. Show the observed gain and the cost of diverting a scout.

### Prevent accidental answer leakage

Keep an authoritative state, an observation projection and a separate player reveal. Exclude hidden values, the original private command, future results and seeds that encode the answer from model inputs. Evaluate pre-discovery plans with known observations or estimated physics. Otherwise parallel simulations become a free oracle. Every lab query spends the same budget. Test that two hidden worlds with identical observations produce identical model requests.

## 06   How the AI adapts

Use four roles with a shared event history. They can run as tasks in one service. Individual robot movement remains deterministic. Ask the model for changes to reusable strategies when conditions change, when a test fails or when an improvement budget is available.

| Role | Receives | Produces |
|---|---|---|
| Explorer | Visible terrain, unexplored cells, route costs | A prioritized survey and sample plan |
| Scientist | Measurements, instrument bounds, budget | Candidate model family and next measurement |
| Engineer | Queues, deficits, available machines, failures | A constrained production and routing policy |
| Governor | Rollout scores, uncertainty and live constraints | Ranked feasible choices with tradeoffs |

### First policy language

```json
{
  "schemaVersion": 1, "baseRevision": 8,
  "weights": {"copper": 6, "iron": 4, "samples": 1},
  "reserveHaulers": {"iron": 2, "copper": 3},
  "powerOrder": ["refinery", "assembly", "mill", "smelter"],
  "backupCopper": true, "minBatteryPct": 35,
  "route": "least_congested"
}
```

Check integer weights in 0–10, feasible fleet reservations, unique known machine classes and a battery threshold in 0–100. Append omitted classes in stable order. Stop the backup mine below its threshold. Route options are shortest, least congested and avoid central. Reject unknown keys. Never execute arbitrary model text. If simple weights saturate, add bounded condition/action rules for stock, queues and time of day.

### Evolution and deployment

1. Freeze a snapshot and evaluate the incumbent plus a deterministic fallback. Generate two alternatives initially. Grow to eight slots with one elite, two mutations, two combinations, two failure-directed changes and one novel policy.
2. Run all policies from the same state on matched disturbances. Discard invalid policies and deduplicate equivalent behavior. Log reasons. Feed queue peaks, idle time and battery minima into the next proposals.
3. Rank feasible policies by mean exports, then lower stalled time and lower energy per export. Validate the finalist against the incumbent from a fresh snapshot over one full day. Require a clear gain, initially one extra export, or keep the incumbent.
4. Commit at a tick boundary after checking the world revision. Cancel stale work on human intervention. Preserve physical state. A policy rollback changes future decisions only. Rewinding explicitly creates a separate branch.

## 07   Runtime and repository boundaries

### Recommended starting stack

Use a TypeScript workspace with React, Vite, Three.js and React Three Fiber. The Node service owns the simulation, WebSocket sessions, inference adapter and worker pool. Share schemas with Zod. Use SQLite or append-only JSON lines for runs. Introduce a Python service with FastAPI, NumPy and SciPy only if the laboratory needs it. This reduces integration work during the first two days.

| Proposed path | Responsibility |
|---|---|
| apps/web | Desktop, WebXR, voice controls, observer camera and replay |
| apps/server | Session lifecycle, snapshots, event ordering, quotas and model access |
| packages/sim | Pure tick function, routing, inventory, sensors, scoring and state hashes |
| packages/contracts | Versioned commands, observations, policies and wire messages |
| packages/search | Baselines, candidate scheduling, worker evaluation and selection |
| scenarios/split-river | Map, recipes, warm start, interventions and reference fixtures |
| experiments | Benchmark runner, raw logs, analysis and chart inputs |
| docs | This design, decision log, Nexus evidence checklist and demo script |

### Minimum interface

- POST /sessions creates a seeded round and returns a session ID and scoped connection token. GET /sessions/{id}/snapshot supports recovery.
- WS /sessions/{id}/live carries client intent and server events. Each server message includes sequence number, tick, world revision, message type and payload. Send state deltas at a controlled rate and full snapshots after reconnect.
- Event types include command.accepted, command.rejected, candidate.started, rollout.completed, policy.applied, discovery.measured and round.ended. Include candidate ID and snapshot tick in projections.
- GET /runs/{id}/replay returns a redacted manifest with scenario and engine versions, seed, accepted inputs, policy commits and checksums. Replays consume logged outputs and require no model calls.

### Reliability

Use one writer per world. Isolate evaluation workers from the live tick loop. Limit CPU time, memory, queue length and per-session spend. Keep API credentials on the server. Discard raw voice after transcription by default. Store only sanitized command events for public replays. On overload, reduce evaluation breadth before slowing the visible factory. On provider failure, continue the incumbent and visibly identify fallback mode.

## 08   Inference and cost control

### Separate development access from runtime inference

Every participant builds through their registered Nexus account. The application uses an independent provider adapter. Test a real runtime request before promising a particular model, endpoint, price or concurrency. A Nexus booster does not establish a public serverless quota. Record model ID, mode, response usage and limits from the account actually used.

### Spend tokens on decisions

Keep stable rules and schema at the beginning of each request. Send compact state summaries, observed failures and the candidate’s goal afterward. Ask for structured strategies with conditional responses, testable predictions and short descriptions. Keep simple commands short. Generate deeper alternatives only when they materially differ. Measure accepted useful proposals per second.

A worker takes a relevant task when idle. Cancel obsolete generations on revision change. Stop on budget exhaustion, no active player, repeated identical behavior or a plateau. Never delay a winning strategy solely to fill all slots. Maintain a queue for exploration only while further progress is plausible.

| Capacity illustration | 1 stream | 4 streams | 8 streams |
|---|---|---|---|
| 20k tokens at 250 tok/s per stream | 80 s | 20 s | 10 s |
| 20k tokens at 1,200 tok/s per stream | 16.7 s | 4.2 s | 2.1 s |
| Continuous output at the faster rate | 72k/min | 288k/min | 576k/min |

These are arithmetic lower bounds for balanced independent work. They exclude prefill, request queues, reasoning beyond the budget, serial dependencies and simulation. The earlier 20k-token example assumed eight long policies. A compact policy may need far fewer tokens. Use measured lengths in the final pitch.

### First account experiment

1. Test one stream. Record time to first token, output tokens, total latency, parse success and billable usage. Repeat with 2 and 4 concurrent calls if permitted.
2. Compare actual median and tail latency across identical workloads. Detect throttling, back off on 429s and cancel on disconnect. Keep a single-stream mode.
3. At an illustrative $4.80 per million output tokens, 200k costs $0.96 before input and other fees. Confirm current pricing. Start with a per-round allowance and a hard daily account cap approved by the team. No public run should spend without bounds.

## 09   Desktop, voice and Quest 3

### Visual language

Use an original miniature industrial diorama on a dark graphite base. Warm orange belts carry visible cargo. Cyan lines trace electricity. Violet crystals mark discoveries. White robots signal loads with symbols. Pair color with movement, labels and icons. A stopped belt, growing queue and dimmed district should explain a failure before a player opens any chart.

### Desktop composition

The central factory fills most of the viewport. A small top strip shows exports per minute, battery, time and the next possible intervention. A lower tray presents three alternative futures, each with a plan, predicted output and main tradeoff. Selecting a future highlights affected routes. A side panel reveals code-like policy details, experiment results and actual model throughput on demand.

Use distinct labels for live state, simulated forecast and recorded replay. Keep the forecast tied to its source tick. When a plan wins, animate the affected route on the real map. Replace the forecast with actual results after its horizon expires.

### Quest 3 tabletop

The team has a Quest 3 and developer account. Use the same HTTPS web client and scene. Feature-detect immersive VR, enter on a user gesture and support controller rays first. Place a stationary table in comfortable reach. Offer recenter, rotate and scale. Avoid forced camera motion. Pin future miniatures around the table. Use simplified routes or thumbnails for secondary worlds.

1. Point to a bridge and press select. Show the selected target in both headset and spectator view.
2. Hold push-to-talk and say “Close this for one minute.” Display the recognized command and countdown. Confirm with the trigger.
3. Pick a future to inspect its changed routes. Watch the live world adopt the chosen strategy. Offer a reset without leaving VR.

### Hardware gate and fallbacks

Test a real device on day one. Verify secure origin, session entry and exit, controllers, microphone permission inside and outside XR, recording and spectator visibility. Test a sustained busy scene. Profile frame times and reduce shadows, particle effects and draw calls with instancing. Preserve the headset’s selected refresh target.

If speech capture fails, use controller presets or a paired desktop microphone. If XR is unstable, retain the complete browser demo. Record the headset interaction separately and identify it honestly. Mixed reality, hand tracking and spatial room mapping are optional.

## 10   Evidence and evaluation

### Research question

At what disruption frequency does the controller fail to recover? More output is useful only if it improves the factory’s behavior before the next change. Separate the benefit of faster inference from the benefit of evolutionary search.

| Arm | Inference | Selection |
|---|---|---|
| R | None | Fixed controller and a congestion-aware heuristic, reported separately |
| A / B | Standard / Ultra-fast | Independent proposals with identical rollout scoring |
| C / D | Standard / Ultra-fast | Iterative proposals using execution feedback |

Use identical model weights where available, prompt rules, concurrency, simulator version, seeded starting states and disturbance schedules. If endpoints differ in weights or configuration, label the comparison accordingly. If only one endpoint is available, show measured live performance and a clearly marked delay-injection study. Never present emulation as a measured provider comparison.

### Minimal experiment

- Begin with three scenarios and five paired seeds. Include a bridge closure, power reduction and combined event. Freeze separate unseen seeds before tuning. Start at 30- and 60-second event intervals. Add 10, 15 and 120 seconds if feasible.
- Make interventions follow wall time while live simulation advances at its fixed rate. Advance speculative worlds faster. Keep evaluation workers and CPU limits equal. Count canceled, invalid and timed-out calls.
- Report exports over 180 seconds, worst battery level, time to recover, valid policies per second, elapsed time to first improvement, total tokens and cost. Plot paired differences and show the number of runs. Treat small samples as exploratory.
- Repeat on equal generated-token budgets. Report a cost-matched comparison if pricing differs. Use actual billable counts. Avoid extrapolating across untested concurrency.

### Scoring definitions

Use a matching undisturbed reference with the same initial state and fixed controller. After warm-up, sample rolling 30-second exports once per second. For each positive reference window, compute min(1, actual / reference). Resilience is the mean across valid windows. Report excluded windows. A run with no valid reference is unscorable.

Recovery begins at the disruption and ends when output stays at or above 90% of reference for 10 consecutive valid seconds. Mark a new disruption before recovery as interrupted. Mark remaining failures at round end as unrecovered. Report these counts beside recovery time. Keep raw exports visible because resilience caps gains at 100%.

## 11   Delivery plan and release gates

The build window is already open. Plan from Tuesday 15 December, Munich time. Aim to submit on Sunday evening with time left for broken links or upload issues.

| Date | Deliverable and exit test |
|---|---|
| Tue 15 | Confirm team accounts, track, model option and real API access. Test Quest entry and speech. Run a headless reference scenario with stable exports and one reproducible disruption. |
| Wed 16 | Show two alternative futures from one snapshot. Replace one with a model proposal. Verify the policy changes actual exports. If the scene is too complex, keep the bridge, buffers, grid and backup mine. |
| Thu 17 | Finish desktop interaction and replay. Add the headset selection flow. Test one unknown material if the main loop works. Freeze the scoring protocol. |
| Fri 18 | Deploy a capped public demo. Invite fresh players. Observe the first minute without coaching. Run paired benchmarks and record failures. Submissions open. |
| Sat 19 | Fix the most common confusion. Profile Quest. Capture clean desktop and headset footage, the real model run and Nexus evidence. Freeze features. |
| Sun 20 | Verify a clean setup, hosted link and replay. Record final narration. Submit, archive the submitted version and confirm status. |

### Ownership for a four-person team

Airat can own search, inference and evaluation. A simulation engineer owns routing, economy and replay. A frontend engineer owns the diorama and XR. A fourth teammate owns deployment, user testing, evidence and editing. Actual roster remains open. With two people, split simulation/search and client/demo. Cut optional science and mixed reality before cutting reliable tests.

### Release gates

- **P0** — Playable desktop scene, one meaningful disruption, two comparable futures, a live Fireworks-generated policy, measured deployment outcome, retry or fallback, instructions and Nexus evidence.
- **P1** — Quest controller selection, voice input, a hidden-law experiment and a public challenge round. Prototype these early. Preserve whichever work reliably.
- **P2** — Mixed reality, procedural maps, multiplayer, unconstrained building placement, richer laboratories and persistent worlds.

If all strategies tie, inspect the bottleneck and policy expressiveness before increasing model calls. If the heuristic wins, show that result and investigate recovery under different conditions. Never weaken a baseline to create a better demo.

## 12   Submission and demo

### Competition checklist · checked 15 December 2026

The proposed choice is Indie, open-weight only, if the team is independent and eligible. Confirm the category before development and ask how prior brainstorming or other model assistance must be disclosed. Startup judges emphasize execution and immediate customer use. Indie judges emphasize originality, ambition and end-to-end operation. Both require Nexus. No numerical weights are assumed. [1–4]

- Register each builder with their Nexus email. Use the matching account for actual project work. Enter once, under one track and model option, with up to five people. Keep a dated record of tasks, commits, model settings and usage.
- Build a new project during the window. Credit dependencies, assets, outside assistance and material generated components. Include the redacted Nexus dashboard showing models and usage or spend. Remove secrets and private information.
- Daily booster challenges are scheduled for 15–19 December at 18:00 Munich time. For the next review, submit the requested social post link and screenshot before midnight. Confirm the live instructions. The booster applies to eligible Nexus calls.
- Supply the live URL, repository or requested access, clear start instructions, video, team details and a timestamped submission copy. Check the current form for limits. Deadline is Monday 21 December 2026 at 07:59 UTC, 08:59 Munich time. [1–3, 5]

### Proposed 105-second video

| Time | Picture and narration cue |
|---|---|
| 0–12 s | Show the tabletop. “Factory planners need to know what will still work after a disruption. Let’s close the busiest bridge.” Use an actual input. |
| 12–32 s | Follow the stranded copper and falling exports. Explain how the engine copies the world and tests competing strategies. |
| 32–52 s | Inspect two plans. Show a real policy commit and the observed result. Leave a failed candidate visible. |
| 52–70 s | Reveal the hidden material if working. Otherwise show a second player intervention and a new response. |
| 70–87 s | Compare matched runs with a clear legend, sample size and measured recovery. Identify recorded footage. |
| 87–105 s | Show the coding agent and model option. Say “My favorite feature about Fireworks Nexus is…” and finish with an actual build example. End on the play link. [2] |

This length is a creative target. Recheck the live submission guide and use a real team member’s narration if presenter rules remain unclear.

## 13   Start here in the new project

### Copy-ready first coding brief

> Read ENTROPY.md as the design baseline. Inspect the current folder and its instructions. Preserve existing work. Start with a deterministic TypeScript simulation and a small browser view of Split River Works. Implement fixed ticks, transport, buffers, exports, bridge closure, snapshot forks and replay. Compare a shortest-route controller with a congestion-aware alternative under identical conditions. Show predicted versus realized deliveries. Add tests and document the commands. Use a labeled fixture provider until a real server-side inference request works. Keep XR and the science lab independent of the first playable path. Report measured results, remaining risks and the next smallest playable improvement.

### Acceptance tests for the first pull request

1. A fixed scenario and command log produce identical final checksums across three runs. A fork cannot mutate its parent. The browser and workers use the same simulation package.
2. The warm-start world exports modules. Closing the bridge reduces output over a calibrated interval. Reopening it restores reachability. At least one feasible policy changes the measured outcome.
3. An invalid target, negative weight, repeated event ID or stale response cannot corrupt inventory or install an obsolete plan. A disconnected provider leaves the factory running.
4. An observer can identify the blocked route, read the predicted difference and see the actual outcome. Fixture, live and replay statuses remain visible.
5. The README lists exact install, test, scenario and development commands. A fresh checkout runs without a secret in fixture mode. No credentials enter client bundles or logs.

### Decisions to record before scaling

Confirm team and model category, actual runtime quota and spend cap, Quest audio path, hosting and the reference scenario. Record each choice with date, owner, evidence and fallback. Keep ENTROPY as a working title pending a name check.

### Why these choices survived brainstorming

The original Many-Worlds Coder plan proposed 16–32 programs, generated tests and a competitive-programming benchmark. Keep its parallel search, stress testing and visible eliminations. A deterministic factory supplies independent scoring and legible consequences. Candidate agreement alone cannot establish correctness. The earlier 377k-token estimate per task also assumed substantial concurrency. The new design works with one stream and scales after measurement.

The alternative app generator contributed visual selection. The world-building game contributed voice and rule changes. The black-box scientist contributed hidden laws. A generic focus group, repository porter and unrelated coding benchmark are outside the current game.

## 14   Research extensions and sources

### After the core challenge works

**Quantum laboratory.** Let the player hide a one-dimensional potential. Offer a small family of wells, barriers and oscillators. Give the agent simulated observations and a fixed experiment budget. Estimate parameters with a numerical solver. Score prediction of unseen measurements and show multiple plausible answers when the data are ambiguous. A floating wavefunction makes the experiment visible in VR.

**Materials discovery.** Use a licensed, precomputed MOF property table as a finite simulated laboratory. Hide target values, allocate a fixed query budget and compare selection strategies against random, greedy and Bayesian baselines. Tie a successful candidate to a simulated factory upgrade. Report dataset scope and distinguish table lookup from experimental validation.

**Further science.** Chemistry and protein-related visualizations were mentioned as future directions. They have no dependency in the competition build. Keep the default challenge understandable without specialist knowledge. Add only one research extension after the main loop has been tested.

### Reference register

The numbered sources below preserve the competition context for a new conversation. Recheck live pages before submission. The sponsor’s pages provide more detail than the platform overview. Current official rules take precedence over this planning document.

1. [Fireworks event, tracks, eligibility, challenges and schedule](https://ultra-fast-buildathon.fireworks.ai/)
2. [Fireworks video and submission instructions](https://ultra-fast-buildathon.fireworks.ai/what-to-submit)
3. [Participant waiver, verification and disclosure requirements](https://ultra-fast-buildathon.fireworks.ai/waiver)
4. [Advertised prize categories](https://ultra-fast-buildathon.fireworks.ai/prize)
5. [HackerSquad builder guide and project entry](https://hackersquad.io/events/fireworks-ultra-fast-buildathon/resources)
6. [Meta WebXR overview](https://developers.meta.com/vr/documentation/web/webxr-overview/)

### Evidence still needed

The sponsor advertises up to 1,200+ tokens per second. It is a planning reference, not a measured result for this app. No sustained concurrency, cost, headset performance, scoring advantage or success rate has been established. Keep a dated evidence folder with raw benchmark logs, redacted Nexus usage, selected playtest recordings with consent and the submitted revision.

**Definition of success** — A stranger changes one rule, sees why the factory struggles, watches alternatives compete and understands what changed after the AI acted. The team can replay and measure the result.
