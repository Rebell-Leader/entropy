Look at WP8 (reviewer, 2026-12-19 13:50 CET, branch `wp8-visual`, localhost:5173 at 1,280 × 720). Clear step forward: machine silhouettes, smoke, vehicles with cargo, dashed roads, bridge rails and the closed-bridge barrier all read. Round 2, in priority order. Only `src/web`, `src/search/loop.ts` (item 6) and tests change.

1. The factory is too small on the page. At 1,280 × 720 the map is about 500 × 290 px; the lower half of the screen is the chart and an empty tray. Layout: the canvas takes at least 62% of the viewport height. The chart is 90 px. The tray is a 36 px bar ("Candidate futures · idle") while there are no candidates and expands to 170 px when the first card arrives. The code column on the right is collapsed until a card is selected. The map is fitted to the canvas by its larger dimension with a 3% margin.

2. Too dark, too little contrast. Machines and vehicles sink into the ground. Ground slabs about #39424d, background #14181d, roads lighter than the ground (#566170) with white dashes. Raise the hemisphere light until machine side faces are clearly lit. Give each machine kind one saturated accent colour on roof or tanks. The slab edge must be visible against the background.

3. It still reads as a top view. Check that the camera pitch is really 50° from horizontal (looking down at 50°, not 50° from vertical). Multiply all machine heights by 1.6 and chimney and headframe heights by 2, so that silhouettes and shadows show.

4. "Iron mine" still has no label (north-west machine, the one with the belt to the Smelter). This is the fourth report. Inspect the rendered label elements: find why this one is missing (off-canvas position, zero size, hidden by the canvas edge, or absent from the display config) and fix the cause. The overlap test must also assert that every label rectangle lies inside the canvas.

5. Chart: the command marker is drawn in the same orange as the output line and runs to zero, so it looks like output collapsed. Command marker red (#ef4444), commit marker green, both thin and full height.

6. A failed model call kills the whole search. With the API unreachable the tray showed "search failed: propose failed: 502" and no candidates at all. In `runSearchLoop`, a provider error or timeout for a generation is logged and the generation continues with mutation candidates only; the page shows the badge "model unavailable" and keeps committing improvements. Test: a provider that always rejects still leads to a committed mutation candidate after a closure.

After this the reviewer looks once more; then WP9 and WP10.
