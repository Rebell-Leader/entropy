# WP9 · Chaos round

Goal: give a visitor a reason to play for three minutes: "Can you break a factory that rewrites its own control code?" Uses only what exists. Time box: 2 hours. Only `src/web` and its tests change, plus one pure scoring function in `src/search`.

| Step | Do | Acceptance |
|---|---|---|
| 1 | Scoring function `resilience(actualByWindow, referenceByWindow)`: for each 100-tick window with a positive reference, `min(1, actual / reference)`; result is the mean, as a percentage with one decimal. Also return the worst 600-tick stretch. Pure, in `src/search`. | Unit tests with hand-checked values, including windows with zero reference (skipped and counted) |
| 2 | Reference run: on round start, one undisturbed rollout of the default controller from the warm start over 1,800 ticks in the rollout worker; keep its `exportsByWindow`. | Same seed gives the same reference |
| 3 | Round flow. Button "Chaos round": resets to the warm start, locks speed to 1x, starts a 1,800-tick countdown, gives the player 3 interventions (presets or typed commands), existing cooldown applies. The search runs as usual. HUD shows interventions left, time left, and "output: N% of normal" from step 1, live. | A round can be played start to end with mouse only |
| 4 | End card: resilience percentage, worst stretch, number of controller commits, median time to fix, the three interventions used, buttons "Play again" and "Download log". Wording: "The factory held N% of normal output." No win or lose claim. | Numbers on the card equal a recomputation from the downloaded log (test on a recorded fixture log) |
| 5 | Free play stays the default view; the round is one click away. | First-visit view unchanged |

Out of scope: accounts, a shared leaderboard, new intervention types.
