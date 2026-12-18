Check after Q1–Q6 (reviewer, 2026-12-18 21:20 CET). The page was not seen this time: the local dev server was off and the public URL answered HTTP 502 for about five minutes. One item:

R1. Slow test. `tests/web-client-fixes.test.ts` > "streams candidates and uses the committed controller as the next incumbent" failed once with a 5,000 ms timeout when the whole suite ran on a 2-core machine, and passes when the file runs alone. Give that test, and any other test that spawns rollout workers, an explicit timeout of 20,000 ms. Do not change what they assert.
