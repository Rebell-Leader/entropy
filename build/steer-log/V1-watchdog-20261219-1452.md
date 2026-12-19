Look at U1–U3 (reviewer, 2026-12-19 14:52 CET, `master` at b2b590f, https://entropy-ten-pied.vercel.app at 1,280 × 720, live mode). U1–U3 accepted. WP10 continues on its branch; nothing below interrupts it. V1 is for `master` at 18:00 CET, before the chart and the README.

Round replayed: Close Central bridge · 3 min at tick 2495, typed "close the south bridge for one minute" at tick 2713. Ids are now `ctrl_1_2496_1_1_g1-model-2-0`, `ctrl_2_2714_1_1_g1-model-2-0` and so on; no rejected commit; the search started by the bridge reopening ended "done · no improvement". End card fits without scrolling: 55.8% of normal output, without the controller rewrites 46.5%, 4 commits, median time to first fix 3.8 s, fixed 2 of 2. Preview line read "South bridge queue now 4", equal to the HUD.

V1. Rollout watchdog counts waiting time, not running time.
- Evidence: `tests/search-loop.test.ts` "continues with mutation candidates when the provider always rejects" failed once in a full `npm run check` and in 2 of 3 runs with two busy loops beside it on a 2-core machine: `expected 'no_improvement' to be 'committed'`. It passes on an idle machine. A search result must not depend on machine load.
- Cause in `NodeRolloutHost`: every evaluation starts a new worker with `--import tsx` and the 3,000 ms timer starts when the worker is created, so worker start-up is counted.
- Same pattern in `WorkerRolloutHost` (the browser): one worker, every request is posted at once, each timer starts when the request is posted. Read from the code, not reproduced in a browser: a candidate that hangs makes every request queued behind it wait, and `resetWorker('timeout')` then answers all pending requests with `timeout`. One bad candidate voids the rest of its generation.
- Fix: the timer covers running time only, and a timeout fails one request.
  - `WorkerRolloutHost`: keep a queue in the host, post one request at a time, start the timer when it is posted. On timeout answer that request with `timeout`, terminate the worker, start a new one and continue with the queue.
  - `NodeRolloutHost`: the worker posts `{ type: 'started' }` before it compiles the controller; the timer starts on that message. Keep a separate 20,000 ms limit for start-up.
- Tests: (a) with the `WorkerLike` test factory, a batch of `hangs.js`, `congestion.js`, default evaluated together returns `timeout` for the first and real summaries for the other two; (b) a fake worker that delays its first answer by 4,000 ms because of start-up, not because of the controller, does not time out in `NodeRolloutHost`; (c) the test named above passes 5 times in a row with two busy loops running.
- No change to the 3 s limit itself or to the sandbox rules.

Order from here:
1. WP10 on `wp10-dispatch`, hard stop 18:00 CET, unmerged if its gate is not met. Write the measured table into `BUILD_LOG.md` either way.
2. 18:00 CET on `master`: V1, then the results chart, then the README pass. For the chart use both suite outputs in `experiments/out` (18 Dec and 19 Dec), not only the better one.
3. Feature freeze 20:00 CET.
