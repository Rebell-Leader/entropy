Fourth look at the page (reviewer, 2026-12-18 16:45 CET, built-in browser, live mode, 800 × 600 pane). Central bridge closed for 3 minutes: first controller committed after 1.80 s; winner forecast 41 against 32 for the running controller; hand-written reference 39. Number formatting is fixed. Final polish list for the web version. You are authorized to change `src/web` and its tests. No new features beyond this list.

Q1. Forecast lines are not drawn. After the commit nothing appears to the right of the "now" marker on the chart; the legend entries "without the change" / "with the change" have no lines. Fix it and add a test on the function that builds the two series (non-empty, starting at the commit tick, one value per chart step up to commit + 2,400 ticks). Make the chart 120 px high.

Q2. Three different forecast numbers on screen. After that commit the HUD showed "next 4 min forecast 29" while the winner's card said "41 (+9 vs 32)". Use one source: before a search the HUD shows the running controller's forecast from the current state; from the moment a controller is committed it shows that controller's confirm forecast, and the card and the chart use the same numbers.

Q3. Labels. "Iron mine" still has no label. "Assembly" is still hidden behind "Export dock". Labels at the right edge are clipped ("Backup mine DISABLE", "Export dock STAR"): for machines in the right quarter of the map, anchor the label to the left of the machine.

Q4. "What changed" line (P3): present in the banner; make sure it is also on the winner's card, since the banner disappears after 6 seconds.

Q5. Reset. Add a "Reset factory" button in the footer that returns the world to the warm start, clears candidates, chart markers, forecast lines and the run log, and keeps the provider. Needed for repeated demo takes and for visitors.

Q6. Wide screens. At 1,440 px width and above, put the HUD on one row and let the canvas take the freed height. Check nothing overlaps at 1,280 × 720 and 1,920 × 1,080, the sizes the video will be recorded at.
