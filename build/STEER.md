Look at L1 and WP9 (reviewer, 2026-12-19 14:30 CET, `master` at b7de5ab, https://entropy-ten-pied.vercel.app at 1,280 × 720, live mode). L1 accepted: canvas 490 px high with an idle tray, 359 px with cards. WP9 accepted with three corrections to the end card. `npm run check`: 46 files, 395 tests green.

Round played: Chaos round, one intervention (Close Central bridge · 3 min, effective tick 2630). First commit 2.52 s after the command, 3 commits, end card "The factory held 72.2% of normal output", worst 600 ticks 50.0%, median time to fix 6.6 s. No console errors.

T1. Resilience formula (my spec in WP9 step 1 was wrong; replace it). The per-window `min(1, actual / reference)` punishes a shift in timing: south bridge closed 3 min with `congestion.js` exports 43 of 43 and scores 90.7%.
- Headline: `min(1, sum(actual) / sum(reference))` over the round, as a percentage with one decimal.
- Worst stretch: minimum over every 600-tick stretch (six consecutive 100-tick windows, sliding by one window) of `min(1, sum(actual) / sum(reference))`; stretches with a zero reference sum are skipped.
- Live HUD value uses the same formula over the windows completed so far.
- Hand-checked values for the tests (warm start seed 1, reference windows `4,2,2,2,4,2,1,3,2,2,3,2,2,2,2,3,3,2`, total 43):
  - actual `4,2,2,3,2,1,2,0,1,2,1,2,0,1,1,1,0,1` (26) gives 60.5%, worst 28.6%.
  - actual `4,2,2,3,3,0,2,2,3,2,1,1,1,2,1,1,1,2` (33) gives 76.7%, worst 50.0%.
  - actual `4,2,2,3,2,3,2,2,2,3,2,3,2,2,2,3,3,1` (43) gives 100.0%, worst 92.9%.
- Update `tests/resilience.test.ts`, `tests/round.test.ts` and the fixture log expectations.

T2. Add the comparison that gives the number a meaning: what the same round would have been with no controller change.
- At round end, one rollout in the rollout worker: warm start, default controller, the round's intervention commands applied at their effective ticks, 1,800 ticks, no `set_controller`. Add an optional `commands: { tick: number; cmd: PlayerCommand }[]` to the `RolloutHost.evaluate` request for this; without it behaviour is unchanged.
- End card headline becomes two lines: "The factory held N% of normal output." and "Without the controller rewrites: M%." Add a fifth tile "Without rewrites" with M and its worst stretch. Write M into the `round.end` log record.
- Wording stays as above. Do not write "the model" in this sentence: commits can come from model proposals or from mutations.
- Tests: (a) the counterfactual equals a live `LocalSimHost` run fed the same commands with the search disabled, window by window; (b) with no interventions the counterfactual equals the reference (100.0%); (c) for Close Central bridge · 3 min at effective tick 2630 my measurement of the unchanged default controller was 26 exports of 43; assert the value your run produces and record it in `BUILD_LOG.md` if it differs.

T3. "Median time to fix" on the card is the median over all commits (2.52 s, 6.6 s, 12.6 s gave 6.6 s). A later commit is an improvement, not a fix. Change to one value per intervention: seconds from the intervention's command to the first commit of the search it triggered. Tile label "Median time to first fix". If an intervention had no commit before the round ended, it is left out of the median and the tile shows "fixed k of n".

Then, in this order:
1. Merge T1–T3 to `master`, redeploy, tell the reviewer.
2. WP10 (`build/WP10-dispatch.md`) on a new branch `wp10-dispatch`. Hard stop 18:00 CET: if the gate in that file is not met by then, stop, leave the branch unmerged, write the measured table into `BUILD_LOG.md`.
3. Between 18:00 and 20:00 CET, on `master`: one results chart from the existing suite output in `experiments/out` (no new live runs needed), and a README pass: public demo URL is the Vercel one, Render is retired, measured results table matches `docs/decisions.md`, Chaos round described in two sentences.
4. Feature freeze 20:00 CET. After that only fixes for defects found while recording.
