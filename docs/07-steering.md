# Win assessment and steering

> After this was written the team chose option A (`08-code-controllers.md`). S1, S4 and S7 are superseded: no standard-vs-Ultra-fast race, runtime uses `auto`, experiments are arms S/M/H. S2, S3, S5, S6, S8, S9, S10 stand.

Written 2026-12-17 evening, after looking at public entries. Probabilities are judgment, not measurement.

## 1. The field, as far as it is visible

| Entry | What it is | Source |
|---|---|---|
| Faultline | Breaks a GitHub PR with generated adversarial tests | https://hackersquad.io/events/fireworks-ultra-fast-buildathon/projects/cmxqsgxvn009ips2377sa1d11 |
| QuerySwarm | Races four SQL rewrite strategies through the Nexus router, keeps the fastest correct one | https://hackersquad.io/events/fireworks-ultra-fast-buildathon/projects/cmxqdh2t8008sps23a66pm0tw |
| Account Desk | Client follow-up agent with per-write approvals | https://hackersquad.io/events/fireworks-ultra-fast-buildathon/projects/cmxqc9los008mps23re0qe211 |
| IncidentLens | Logs + repo → root cause, failing test, patch. Solo, Indie | https://hackersquad.io/events/fireworks-ultra-fast-buildathon/projects/cmxpts66r0072ps23fv9wizxr |
| Nexus Private Mode | Sandboxed coding agent with network kill switch | https://hackersquad.io/events/fireworks-ultra-fast-buildathon/projects/cmxoqzjv60010ps23i6ykp4lm |
| vigild | Self-healing VPS agent, runtime diagnosis via Nexus. Solo, Indie, open weights | https://github.com/s4chdev/vigild |
| Speed Dial | Safety judge for agent tool calls, measures Ultra-fast vs standard. Solo, Indie | https://github.com/kshitij1010/speed-dial |
| CellProof | Spreadsheet → verified web app. Indie, runtime on Nexus Auto (`model: "auto"`) | https://github.com/Patricio1981/cellproof |
| TestForge | Generate many tests, select by execution. Solo, Indie | https://github.com/Radjarecehan/testforge |
| FlashDigest | Summarizer with a live latency meter. Indie | https://github.com/zynthlabsio/flashdigest |
| Experiment Flight Simulator | Crash-tests A/B designs in simulation. Indie | https://github.com/marcwitasee/experiment-flight-simulator |
| Disagreement Engine | Three models vote on a claim, cost ledger. Indie | https://github.com/Klowor2002/fireworks-disagreement-engine |
| Myceline | Controller-governed agent runtime. Indie, open + closed | https://github.com/itecob/myceline |

What this sample shows (13 entries, found by search, not a census):

1. Five entries already have a recorded video on HackerSquad, four days before the deadline. We have no code.
2. Almost all are developer or operations tools. None is a game, a 3D scene or XR. ENTROPY will not be confused with anything else.
3. "Generate many candidates, select by execution" and "show Ultra-fast vs standard latency" are already common (QuerySwarm, TestForge, Speed Dial, FlashDigest). Our mechanism is not unique. Our form is.
4. Serious entries treat "Nexus use" as two things: built through Nexus, and runtime inference through Nexus Auto. They publish a build log and a disclosure section.
5. Most Indie entries that state a category chose open-weight only. One of the sample chose open + closed.

Total field size is not published. A $100K online event with entries already this visible suggests 100+ submissions. Assume 50–150 in Indie / open-weight only.

## 2. Chances

| Scenario | P0 works end to end by Sunday | Podium, if it works and the video is good | Podium overall |
|---|---|---|---|
| Plan as it stood this morning (full ENTROPY scope incl. XR, voice, lab, experiments) | ~20% | ~20% | ~4% |
| Plan in `06-build-plan.md` before this file | ~45% | ~20% | ~9% |
| With the steering below | ~55–60% | ~20–25% | ~12–15% |

Reasoning: three podium places in the category. A working, good-looking ENTROPY is a top-decile Indie entry on originality and ambition, which are two of the four stated criteria. It is weaker than the developer tools on the first criterion, "how well the project uses Nexus", unless Nexus is visible in the product and the build story. The $10K special prizes are undefined and add a little. The dominant term is still whether it works by Sunday.

## 3. Steering

| ID | Change | Why | Cost |
|---|---|---|---|
| S1 | Runtime calls go through Nexus Auto (`model: "auto"`) by default. Explicit standard and Ultra-fast ids only for the speed comparison. Show the model that served each candidate on its card. | Criterion 1. Others already do it. | 1 h, after the WP0 test |
| S2 | Start `BUILD_LOG.md` and screen recording tonight. Each session: time, builder, task, harness, model served, what worked, what failed. | Video part 2 and "how we used Nexus" cannot be recreated on Sunday. | 5 min per session |
| S3 | Decide the model category tonight. Option A: stay open-weight only. Option B: switch to open + closed (Nexus Auto passes hard turns to your own Claude/Codex account). | B gives a stronger coding model for the hard parts, which raises the 55% term. The sample suggests B is the less crowded podium, with the same prize table. B also fits the disclosure in `docs/README.md` better. B needs a Claude or Codex subscription or keys for the builders who use it. | A decision, and Q1 |
| S4 | The centerpiece is Race mode: two or three copies of the same factory, same seed, same disruption, same prompts. Lane 1 standard path, lane 2 Ultra-fast, optional lane 3 mutation search without a model. | It shows the consequence of speed, not a latency number. It is cheap because the sim is deterministic and client-side. If the lanes come out equal, that is shown as measured and the pitch moves to model vs no-model. | ~6 h, replaces the experiment arms as the main evidence |
| S5 | XR is a 3-hour box on Saturday evening for one video clip: enter VR, point, close the bridge. No in-headset panels, no voice in headset. | Most of the "ambition" value is one shot of a person leaning over the factory. | 3 h, hard stop |
| S6 | Voice is desktop only, 2-hour box, after deploy. | Same reasoning. The presenter speaking a command is a good video beat. | 2 h |
| S7 | Experiments shrink to one chart: time to recover, arms S (no model), A (standard), B (Ultra-fast), from recorded runs. | Honesty about R1 without a research project. | overnight run |
| S8 | Show something at the Friday prototype showcase, even the 2D debug view with a bridge closing. Ask on Discord when and how. | Organizers see the project before judging. | 0 |
| S9 | Confirm Ultra-fast is enabled for the runtime key tonight. Another team's notes say it is earned through the daily challenges (unverified). Do today's and tomorrow's challenge. | S4 depends on it. | 30 min |
| S10 | Sunday is for the video. Feature freeze Sun 12:00. Record gameplay footage Saturday night. | Judges with 100+ entries decide from the video. | planning |

## 4. One-line description (≤ 180 characters)

> Break a running factory, then watch an open model rewrite its control code, test it in parallel futures and hot-swap the winner. Built in days with OpenCode on Nexus.

## 5. Notes on sources that disagree

- Deadline: the event page (re-read tonight) says Mon 21 Dec 04:59 UTC in both the rules and the key dates. HackerSquad and several teams' READMEs say 07:59 UTC. Work to 04:59 UTC.
- Team size: the event page says solo or up to five. One team's notes and one aggregator say 3–5. The event page is the authority; confirm on Discord if the team is two people.
