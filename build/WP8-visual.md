# WP8 · Visual overhaul (the diorama)

Goal: at first glance the page reads as a miniature factory, not as boxes on a plane. Readability rules from earlier reviews stay. The agent cannot see the result; the reviewer looks after each session, two rounds at most. Time box: 3 hours in total.
Work on a branch. The production deployment keeps the last reviewed commit until this is accepted.
Only `src/web` and its tests change. No assets from outside: every shape is built from three.js primitives in code.

| Step | Do | Acceptance (reviewer's look unless a test is named) |
|---|---|---|
| 1 | Camera and light. Orthographic, looking north, pitched 50° from horizontal, zoom fitted to the canvas as now. One directional light from the south-west with soft shadows (machines, haulers and bridges cast; ground receives), one hemisphere light, ACES tone mapping. | Box heights and shadows are visible; map still fills the canvas |
| 2 | Ground. Two banks as slabs 0.4 high with a bevelled edge, river recessed between them with slowly moving light bands. Roads as slightly raised strips with a dashed centre line; a disc at each junction. Bridges: deck, two railings, two piers. Closed bridge: barrier arms down and a pulsing red light. | River, banks and bridges read without labels |
| 3 | Machines get distinct silhouettes, each from a small builder function: Mine (dark mound, headframe of four posts with a wheel, ore pile in the ore's colour); Smelter (furnace block, tall chimney, glowing opening); Refinery (three vertical tanks joined by pipes); Parts mill (shed with a saw-tooth roof, a gear on the wall); Assembly (larger hall with lit roof strips, a small crane arm); Export dock (platform with stacked containers); Backup mine as a Mine in muted colours until enabled. A status lamp on a pole beside each, colours as now. | Each machine kind can be told apart with labels hidden. Test: every `MachineKind` and the backup mine has a builder |
| 4 | Life. Running machines move: chimney smoke (instanced fading spheres), gear turns, crane arm swings, tanks pulse. Starved, blocked or unpowered machines stop moving; unpowered ones go dark. Belt shows ore lumps travelling at the belt's rate. Each export drops a container on the dock stack, which shrinks again over a few seconds. | Stopping a machine is visible without reading its label |
| 5 | Haulers. A small vehicle: body, cab, two wheel bars, facing its direction of travel, cargo crate in the item colour, headlights at night. Two or three `InstancedMesh`es. | Direction and load of a hauler are visible at the default zoom |
| 6 | Power and night. A solar array and a battery block as scenery at grid (24, 20); the battery shows its level as lit bars. At night the scene dims to about 55%, machine windows, lamps and headlights glow, the solar array goes dark. | Night looks different from day at a glance |
| 7 | Page styling. One palette: graphite background, orange for belts and ore flow, cyan for power, green and red only for status. Consistent card and panel styling, readable at 1,280 × 720 and 1,920 × 1,080. | No element overlaps another at both sizes |
| 8 | Performance. 60 fps at 1,920 × 1,080 on a laptop with a search running. A "low detail" toggle turns off shadows and smoke. | Frame time logged in docs/decisions.md |

Out of scope: new game rules, new machines in the simulation, external models or textures, XR.
