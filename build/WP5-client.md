# WP5 · Client

Goal: a stranger opens the page, breaks the factory with one click and sees it repaired.
Spec: `03` §6, `08` §4–§5 (X7, X9), ENTROPY.md §02 "The round" and §09 for look and wording.
Start on Friday morning against `LocalSimHost` and the tiny scenario; switch to Split River and worker hosts as they land.

| Step | Do | Acceptance |
|---|---|---|
| 1 | App shell: Vite + React, a zustand store for UI state, `SimHost` wired in, a 2D debug canvas drawing nodes, edges, units, buffers. | Factory visibly runs. This view is the Friday showcase fallback |
| 2 | R3F scene from primitives: ground, river, bridges, machines, haulers as one `InstancedMesh`, cargo color, power state. Unit positions interpolated in `useFrame`. | 60 fps on a laptop |
| 3 | HUD strip and three intervention presets on the selected entity, with preview and confirm. | Closing the central bridge shows the queue and the falling forecast |
| 4 | `WorkerSimHost` and `WorkerRolloutHost` as Vite module workers, with watchdogs X7 and X9. | Committing `hangs.js` by test hook reverts to the previous controller within 2 s and logs it |
| 5 | Search loop in the page using the worker hosts and the HTTP provider. Candidate tray: origin, served model, diagnosis, forecast vs incumbent, status, rejection reason. | Fixture mode end to end in the browser |
| 6 | Code view for the selected candidate: source with the header comments, parent source beside it. Time-to-fix counter from command accepted to controller committed. Forecast replaced by actual after the horizon. | Numbers labeled live / forecast / fixture |
| 7 | Run log download and local replay with checksum verification. | Replay with the network off reproduces the checksums |

Out of scope: XR, voice, text commands.
