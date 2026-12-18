# WP7 · Extras

| Item | Box | Do | Acceptance |
|---|---|---|---|
| XR clip | 3 h, Saturday evening | Same scene inside `<XR>` from `@react-three/xr`, DOM button to enter VR, diorama scaled to a tabletop, controller ray click closes the bridge through the same preset path. Local HTTPS with `@vitejs/plugin-basic-ssl`. No panels, no voice. | One recorded clip from the headset and one of the spectator view. If not working after 3 h, stop |
| Chart | overnight run | `npm run exp`: bridge closure, power cut, both; five seeds each; arms S (mutations only), M (model only), H (both). Metric: ticks to recover to 90% of reference, plus unrecovered count. One figure with run counts in the legend. | JSONL in `experiments/out/`, one PNG or SVG, numbers copied into the README as measured |

## XR clip: notes added 2026-12-18 after the web client was reviewed

Do this only after `build/STEER.md` Q1–Q6 are done and checked, and only with a person wearing the headset; the reviewer cannot see inside it.

| Point | Detail |
|---|---|
| Where to test | The public HTTPS URL opens in the Quest browser, so no local certificate is needed. Redeploy, then test on the device. |
| Camera | The web view uses a fixed orthographic camera. In a VR session the headset camera takes over; wrap the factory in a group scaled so the 32-unit map is about 1.1 m wide, centred 0.8 m above the floor and 0.6 m in front of the start position. |
| Labels | DOM-based labels (`Html`) do not render in VR. In XR mode use `Text` from drei for machine names, or show no labels except on the selected machine. |
| Interaction | No DOM panels in VR. A controller ray click on a bridge closes it for 60 s directly through the same command path, without preview. A click on the floor next to the table calls "Reset factory". |
| Feedback in VR | Closed bridge turns red with its countdown as `Text`; on commit a `Text` line above the table shows "New controller live" and the diagnosis for 6 s. |
| Gate | 90 minutes in: if a person cannot enter VR on the Quest and close the bridge with the controller, stop and drop XR. 3 hours in: stop in any case and record what works. |
| Footage | One take from the headset recording and one of the person wearing it. Label it as recorded in the video. |
