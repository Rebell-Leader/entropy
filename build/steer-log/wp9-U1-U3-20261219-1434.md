Look at T1–T3 (reviewer, 2026-12-19 14:34 CET, `master` at 42211a3, https://entropy-ten-pied.vercel.app at 1,280 × 720, live mode). T1–T3 accepted: 399 tests green; the end card reads "The factory held 60.5% of normal output. Without the controller rewrites: 41.9%.", median time to first fix 4.2 s, fixed 2 of 2. One defect in the search loop found in this round; it goes first, before WP10.

Round played: Close Central bridge · 3 min at tick 2493, typed "close the south bridge for one minute" at tick 2788. 4 commits. Evidence below is from the downloaded round log.

U1. Controller and command ids repeat across searches at the same revision. Must fix on `master` now.
- What happened: the search after the second command ran at revision 2 and committed `commit_2_1_1_g1-model-2-0`, `commit_2_1_3_g3-model-2-0`, `commit_2_1_4_g4-model-0-0`. When the south bridge reopened (tick 3389) a third search started, still at revision 2. Its generation-1 best was again called `g1-model-2-0`, so it registered `ctrl_2_1_1_g1-model-2-0` a second time and sent `commit_2_1_1_g1-model-2-0` again. The engine answered `duplicate_id`, the search ended, the tray showed "error · duplicate_id", and the factory kept the controller tuned for two closed bridges until the round ended.
- Second effect, worse: `WorkerSimHost.worker.ts` does `controllers.set(message.id, compiled.decide)` on every register and the tick loop looks the controller up by `world.controllerId`. A second register under the id of the active controller replaces the running code with no `set_controller` command and no accepted commit. In this round the overwritten id was not the active one. Had only generation 1 committed before, it would have been.
- Fix 1: ids unique per search run. Put the snapshot tick of the search start into both ids: `ctrl_${rev0}_${s0.tick}_${attempt}_${generation}_${candidateId}` and `commit_${rev0}_${s0.tick}_${attempt}_${generation}_${candidateId}`. Deterministic, no clock, no counter outside the loop.
- Fix 2: `register` in `WorkerSimHost.worker.ts` and `LocalSimHost` refuses an id that is already registered (`ok: false, reason: 'duplicate_controller_id'`); the existing entry stays.
- Tests: (a) two searches at the same revision whose generation-1 winners have the same candidate id both commit, and the log has two distinct controller ids; (b) registering a second, different controller under the id of the active controller is refused and the active `decide` gives the same output as before; (c) replay of a log with two searches at one revision reproduces the same final hash.
- Also show a rejected commit in the tray as "search stopped: commit rejected (reason)", not as "error", and keep the last committed controller's card marked as current.

U2. End card height. At 1,280 × 720 the card needs scrolling to reach "Play again". Make it fit without scrolling: five tiles in one row of five or in a 3 + 2 grid with 8 px padding, interventions as one line separated by " · ". No scrollbar at 1,280 × 720 with three interventions.

U3. Command preview shows the wrong queue. `App.tsx` line 521 prints the queue of `selectedEntity`. With the central bridge selected and the typed command "close the south bridge for one minute", the preview said "queue now 0" while the south bridge queue in the HUD was 4. Use the crossing the previewed command targets and name it: "South bridge queue now 4". If the command has no crossing target, leave the line out.

Then, unchanged from the last note:
1. Merge U1–U3 to `master`, redeploy, tell the reviewer.
2. WP10 on branch `wp10-dispatch`, hard stop 18:00 CET, unmerged if its gate is not met.
3. 18:00–20:00 CET on `master`: results chart from `experiments/out`, README pass.
4. Feature freeze 20:00 CET.
