Look at WP11 (reviewer, 2026-12-19 20:18 CET, `master` at e1b3ecc, https://entropy-ten-pied.vercel.app at 1,280 × 720, live mode). WP11 accepted, tasks 0–6. `npm run check`: 49 files, 423 tests green. The watchdog test passed 5 of 5 runs with two busy loops beside it. The feature freeze is in force: the four items below are defects seen in the round, nothing else is added.

Round played: Start chaos round from the start panel; Close Central bridge · 3 min at tick 2495; typed "close the south bridge for one minute" at tick 2785. End card: "You destroyed 19 shipments. The rewrites won back 6 of the 25 shipments your attack would have cost." Unchanged controller 18, with rewrites 24, normal 43. First rewrite after 4.3 s. 3 rewrites, all written by the model. Banner, Rewrites list, three-line chart and the start panel all worked. No console errors.

W1. A rewrite that follows a bridge reopening is reported as a slow answer to the player. The third rewrite came from the search started when the south bridge reopened. The list says "Rewrite 3 deployed 72.0 s after your move" and the HUD says "time to fix 72.02s".
- Each search records what started it: a player disruption, a reopening or other scheduled world change, or "Search now".
- Banner and list: for a player disruption keep "… s after your move". For a reopening write "Rewrite {n} deployed {x} s after the {crossing name} reopened", with x measured from that event. For "Search now" write "… s after Search now".
- HUD "time to fix" and the end card's "First rewrite after" use player disruptions only.
- Test: a log with one disruption and one reopening search gives the two sentences above and leaves the HUD value at the first one.

W2. Committed card in the tray: the change phrases and the model's note are clipped and drawn over the sparkline (card of `g2-model-0-0` in this round). On tray cards show the change phrases on one line with an ellipsis and drop the model's note; the note stays in the code panel. No text may overlap the sparkline at 1,280 × 720.

W3. Two different live counts on one screen. Six seconds after the first disruption the HUD read "shipped 4 · unchanged factory 4 · normal 4" and the chart legend read "Normal 4 · Unchanged controller 4 · With rewrites 6". Use one selector for both: the chart's values. Test: HUD numbers equal the legend numbers for the fixture log at three ticks.

W4. The Rewrites list is below the fold of the side panel at 1,280 × 720, so it is only visible after scrolling. During a round put it directly under the "Your move" heading, newest first, two entries visible, the rest scrollable inside the list.

Then merge, redeploy, tell the reviewer. After that the code is frozen. Sunday is footage, the usability sheet and the submission form.
