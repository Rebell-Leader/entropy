Second look at WP8 (reviewer, 2026-12-19 14:10 CET, branch `wp8-visual`, live mode). Accepted with one layout fix. Brightness, accents, building height, the Iron mine label, marker colours and the collapsed code column are all in. After a 3-minute closure the controller switched the backup mine on, trucks queued at the south bridge, and both forecast lines were drawn.

L1. Layout, second request. At 1,280 × 720 the canvas is still about 318 px high (44% of the viewport) and the idle tray still takes about 190 px of empty space. Make it exact in CSS:
- `.app-shell { display: grid; height: 100vh; grid-template-rows: auto minmax(0, 1fr) 90px auto auto; }` (HUD, stage, chart, tray, footer).
- Tray: while there are no candidates it is one 36 px row with the title and the hint on the same line. With candidates it is 170 px. Nothing else changes its height.
- The stage row gets all remaining height; the canvas fills the stage; the map is fitted to the canvas by the limiting dimension with a 3% margin.
- Result to check by arithmetic in the session: at 1,280 × 720 with an idle tray the canvas is at least 450 px high; with cards at least 330 px.

Then merge `wp8-visual` into `master`, redeploy, and go on to build/WP9-chaos-round.md. WP10 only if it can reach its gate by 18:00.
