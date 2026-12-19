# WP11 · Make the value visible in fifteen seconds

Written by the reviewer on 2026-12-19 16:30 CET from the review entry in `BUILD_LOG.md` dated 16:11 CET and from the published rubric. This file replaces the "Order from here" list in `build/STEER.md`. V1 from that note is repeated here as task 1.

Why: the Indie rubric is User value 40%, Technical execution 30%, Presentation and demonstration 25%, Documentation 5% (https://ultra-fast-buildathon.fireworks.ai/rubrics). The engine is done. A visitor still cannot tell in one minute what to do, what the rewrite changed, or what it was worth.

Rules for every task:
- Work on `master`. WP10 is closed: its gate was not met (2 of 6), `wp10-dispatch` stays unmerged, do not rebase or rerun it.
- No new scenario, no new intervention type, no XR, no voice, no leaderboard.
- Player-facing text says "shipments", not "exports", in the start panel, the round HUD, the round chart and the end card. Other labels stay.
- Wording: "rewrites" or "controller rewrites". Never "the AI recovered" or "the model beat". A commit can come from a model proposal or from a mutation; the card says which.
- Every number on screen is computed from the running round or its log. If the rewrites made the round worse, the card says so.
- One `BUILD_LOG.md` entry per task. `npm run check` green before each merge.

Clock: feature freeze stays 20:00 CET. Tasks 1–4 are the package. Task 5 starts only if 1–4 are deployed by 18:45 CET. Task 6 is documentation and may run until 21:00 CET.

## Task 0 · Housekeeping (5 min)

- The working tree is on `wp10-dispatch` with an uncommitted `BUILD_LOG.md` entry (16:11 CET review). Move that entry to `master` unchanged and commit it there. Leave `wp10-dispatch` as it is.
- Add one line under it: "WP10 closed, branch unmerged, gate 2 of 6."
- Commit this file and `build/steer-log/reviewer-entry-20261219-1630.md`.

## Task 1 · Rollout watchdog counts running time only (V1, 45 min)

Evidence: `tests/search-loop.test.ts` "continues with mutation candidates when the provider always rejects" fails under CPU load with `expected 'no_improvement' to be 'committed'`.

- `WorkerRolloutHost`: keep a queue in the host, post one request at a time, start the 3,000 ms timer when the request is posted. On timeout answer that one request with `timeout`, terminate the worker, start a new one, continue with the queue.
- `NodeRolloutHost`: the worker posts `{ type: 'started' }` before it compiles the controller; the 3,000 ms timer starts on that message. A separate 20,000 ms limit covers start-up.
- Tests: (a) with the `WorkerLike` test factory, a batch of `hangs.js`, `congestion.js` and the default policy evaluated together returns `timeout` for the first and real summaries for the other two; (b) a fake worker whose start-up takes 4,000 ms does not time out in `NodeRolloutHost`; (c) the test named above passes 5 times in a row with two busy loops running beside it.
- The 3 s limit and the sandbox rules do not change.

## Task 2 · The challenge comes first (30 min)

- Start panel, shown on first load and after "Reset factory", centred over the running scene:
  - Heading: "Can you break a factory that rewrites its own code?"
  - Line: "Three disruptions. Three minutes. How low can you push its output?"
  - Primary button, large, orange: "Start chaos round". Secondary text button: "Free play".
  - One small line under the buttons: "An open model writes the factory's control code while you play. Every rewrite is tested in simulation before it is deployed."
- Side panel heading during a round: "Your move · N disruptions left". In free play it stays "Pick something to disrupt".
- Footer shows at most six controls: Run/Pause, speed, "Chaos round" (primary style), "Search now", 3D/2D toggle, "More". "More" opens Low detail, Download log, Replay log, Reset factory.
- Round HUD: remove the "next 4 min forecast" and "policy" items while a round runs (the forecast covers 2,400 ticks, the round 1,800). Candidate cards keep their forecast, labelled "4-min forecast".
- Acceptance at 1,280 × 720: a first-time visitor reaches a running round with one click; nothing in the start panel needs scrolling; free play is reachable with one click.

## Task 3 · The round is counted in shipments, against the unchanged factory (45 min)

Definitions, all integers for the 1,800 ticks of the round:
- `N` normal: sum of the reference windows (43 for seed 1).
- `U` unchanged: shipments of the counterfactual run (default controller, same disruptions, no rewrites).
- `A` actual: shipments of the live round.

Live:
- Recompute the counterfactual in the rollout worker after every accepted disruption (warm start, default controller, all disruptions so far at their effective ticks, 1,800 ticks). Keep its `exportsByWindow`. Before the first disruption it equals the reference.
- Round HUD replaces "output: N% of normal" with "shipped A · unchanged factory U · normal N", each counted over the windows completed so far.

End card, replacing the current headline and tiles:
- Line 1 and 2 by case:
  - `N - U <= 0`: "Your attack did not hurt the unchanged factory." / "Try a different target."
  - `A > U`: "You destroyed {N - A} shipments." / "The rewrites won back {A - U} of the {N - U} shipments your attack would have cost."
  - `A == U`: "You destroyed {N - A} shipments." / "The rewrites made no difference this round."
  - `A < U`: "You destroyed {N - A} shipments." / "The rewrites cost {U - A} more shipments than leaving the code alone."
  - If `A >= N`, line 1 is "The factory lost nothing."
- Three horizontal bars with numbers: "Unchanged controller {U}", "With rewrites {A}", "Normal {N}".
- "First rewrite after {x} s" (first disruption's time to first fix; "No rewrite was deployed" if none).
- "{R} rewrites deployed: {m} written by the model, {k} from mutation search" from the origin of each committed candidate.
- Small line: disruptions used, worst 600 ticks as now.
- Buttons: "Try to do more damage" (starts a new round), "Download log".
- `round.end` log record gains `normalShipments`, `unchangedShipments`, `actualShipments`, `commitsByOrigin`.
- Tests: the five wording cases; card numbers equal a recomputation from the fixture log; check case N 43, U 25, A 31 gives "You destroyed 12 shipments." and "won back 6 of the 18".

## Task 4 · Say what each rewrite changed, in plain words (45 min)

Source of truth is the live sim, not the model's DIAGNOSIS text.
- In the sim worker, after an accepted `set_controller`, emit `controller.change { tick, before, after }` where `before` is the `Settings` in force before the commit and `after` is the `Settings` the new controller returns at its first decision.
- Pure function `describeSettingsChange(before, after, scenario): string[]`, at most three phrases, in this priority:
  1. `backup.enabled` false to true: "switched the backup mine on"; true to false: "switched the backup mine off".
  2. `avoid` gained a crossing: "trucks now avoid the {crossing name}"; lost one: "trucks use the {crossing name} again".
  3. `routing` to `least_congested`: "trucks take the least crowded route"; to `shortest`: "trucks take the shortest route".
  4. Lane share (weight divided by the sum of weights): largest increase of 5 points or more: "more trucks on {source name} → {destination name}"; largest decrease of 5 points or more: "fewer trucks on {source name} → {destination name}".
  5. First entry of `powerOrder` changed: "{machine name} gets power first".
  - Nothing differs: "same settings right now; the new code reacts differently later".
- Where it shows:
  - Banner over the map for 8 s, 18 px text: "Rewrite {n} deployed {x} s after your move: {phrases joined by ' · '}".
  - A "Rewrites" list in the side panel under the controls, newest first, last four entries, same sentence. It stays for the whole round.
  - On the committed card, the same phrases above the model's text; the model's DIAGNOSIS becomes small text labelled "model's note".
- Run log record `controller.change` with `phrases`. Replay ignores it.
- Tests: one unit test per phrase rule with hand-written `Settings`; the fallback; a live `LocalSimHost` test that a commit of `backup_guard`-style settings emits `before.backup.enabled === false`, `after.backup.enabled === true`.

After tasks 1–4: merge, redeploy to Vercel, tell the reviewer. The reviewer plays one round at 1,280 × 720.

## Task 5 · Three lines during the round (60–90 min, only if tasks 1–4 are deployed by 18:45 CET)

- While a round runs and until "Try to do more damage" or "Free play", the bottom chart shows cumulative shipments since round start:
  - "Normal": grey dashed, drawn for the whole round from the reference.
  - "Unchanged controller": orange, from the task 3 counterfactual, drawn only up to the current tick.
  - "With rewrites": cyan, live.
- Red disruption markers and green rewrite markers stay. Legend shows the three current values.
- Free play keeps the current chart.
- Tests: series values for the fixture log; the orange series changes after a second disruption only from that disruption's tick onward.
- If this is not finished and green by 20:00 CET, leave it out. The end card from task 3 carries the comparison alone.

## Task 6 · Documentation and evidence (until 21:00 CET)

- `README.md` line 78 is wrong: "All arms beat the default controller in every disruption". In both suites `congestion.js` ties the default for the firm power cut (53/53) and the slow refinery (44/44). Write: "Mutation-only search and the model arm beat the default controller in every disruption; the hand-written controller ties it in two."
- Rename the suite column "Model (3 runs)" to "Model + mutations (3 runs)" in `experiments/suite.ts` output and in the README. Add one sentence: the model arm is the full loop (3 model calls and up to 8 mutations per generation); mutation-only is the same loop without model calls at equal wall time.
- Publish the evidence. `experiments/out/` is ignored by Git, so the repository shows no outputs. Copy into tracked `docs/results/`:
  - `2026-12-18T12-19-49-955Z-suite.md` and `.json`: the system on `master`.
  - `2026-12-19T13-25-26-365Z-suite.md` and `.json`: label it in `docs/results/README.md` as "WP10 experiment, branch `wp10-dispatch`, prompt with the optional `assign` hook, not merged". It is not a second run of the shipped system.
  - Before committing, search the copied files for `fw_`, `Bearer`, `api_key`, `Authorization` and e-mail addresses; there must be no hit.
- After task 1 is merged, run `npm run exp -- --suite` once on `master` and publish that output in `docs/results/` as the second run of the shipped system. One run only.
- One chart, `docs/results/suite.svg`: per disruption, bars for default, `congestion.js`, mutation-only, model + mutations (median, with the three runs as dots), from the `master` runs only. Embed it in the README.
- README, top section, before the technical part. Facts only, taken from `docs/decisions.md`, `BUILD_LOG.md` and `docs/results/`:
  - Who it is for: students and developers learning how cascading failures, redundancy and adaptive control behave.
  - What they get in three minutes: cause a failure, see which link was critical, read the control code that was written in response, see what it was worth in shipments against the unchanged factory.
  - Measured: time to first rewrite (median range from the suite); recorded rounds with `N`, `U`, `A` (43/25/31 from the 16:11 review; 43/18/26 and 43/20/24 from the reviewer's rounds in `docs/decisions.md`).
  - Limits: one scenario; the model arm is not shown to beat mutation search on final output; desktop browser with WebGL; the hosted demo has a daily token budget; generated code can only return settings.
  - How to reproduce the evaluation: commands, environment variables, expected run time, where the outputs land.
- Disclosure section: add "Review of 19 Dec 16:11 CET by Codex (GPT-6), outside Nexus, no code changes; the WP11 task list was written from it by Claude (reviewer), outside Nexus."
- Create `docs/usability-test.md`: the protocol below and an empty results table. Do not write results and do not link it from the README; a team member fills it on Sunday.
  - Five people who have not seen the project get the URL and no help. Record per person: seconds to start the round; seconds to the first disruption; can they say what the first rewrite changed (yes/no, their words); can they say which bridge was critical and why (yes/no); can they say what the end card means (yes/no); one thing that confused them.
