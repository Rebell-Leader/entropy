# Build plan (option A)

Rewritten 2026-12-17 after the decision for code controllers (`08-code-controllers.md`). Each work package has an agent brief in `build/`. Times are Munich.

## Schedule

| When | Milestone | Proof |
|---|---|---|
| Thu 23:00 | Gates passed | `docs/decisions.md` has the WP0 results |
| Fri 12:00 | Sim core done | Invariant tests green, hashes reproducible |
| Fri 22:00 | Fix works headless | In Node: bridge closes, a fixture code controller is validated, beats the incumbent, is committed |
| Sat 14:00 | Live and deployed | In the browser: a controller written by `auto` is committed. Public URL up. |
| Sun 12:00 | Feature freeze | Only fixes after this |
| Sun 20:00 | Submitted | Confirmation saved |
| Mon 05:59 | Hard deadline | |

## Work packages

| WP | Content | Owner role | Depends on | Brief |
|---|---|---|---|---|
| 0 | Nexus setup, runtime key tests, organizer questions | everyone | — | `docs/09-provider-setup.md` |
| 1 | Package skeleton, contracts, sim core, `LocalSimHost` | sim | — | `build/WP1-sim-core.md` |
| 2 | Split River Works, warm start, calibration, fixture controllers | sim | 1 | `build/WP2-scenario.md` |
| 3 | Rollouts, ranking, mutations, search loop, code pipeline in Node workers | search | 1, 2 | `build/WP3-search.md` |
| 4 | Server, prompt, live provider `auto`, limits | search | 3, WP0 | `build/WP4-server.md` |
| 5 | Browser worker hosts, scene, HUD, candidate tray, code view, replay | client | 1 (starts Fri morning on `LocalSimHost`) | `build/WP5-client.md` |
| 6 | Deploy, text commands, voice box (2 h) | client or fourth | 4, 5 | `build/WP6-deploy.md` |
| 7 | Extras: XR clip (3 h box), one chart | fourth | 5 | `build/WP7-extras.md` |
| 8 | Submission | everyone | all | checklist below |

Two people: person 1 does WP1 → WP2 → WP3; person 2 does WP0 → WP5 → WP4 → WP6. WP7 is dropped except the chart.

Cut order if late: XR → voice → chart → free-text commands → replay UI → third generation of search. Never cut: deterministic sim, bridge closure, candidate futures, one live code controller committed, fixture mode, sandbox rules X1–X9, README, build log.

## Decision gates

| When | Question | If no |
|---|---|---|
| Thu night (WP0) | Does `auto` answer on the runtime key with usable speed? | Runtime stays on fixtures until organizers answer; build continues unchanged. |
| Fri 22:00 | Does a closure cost ≥ 30% and does some controller recover half? | Stop feature work, tune the scenario (WP2 knobs) first. |
| Sat 12:00 | Do ≥ 50% of live model controllers pass X2–X8? | Shorten the contract: model returns a `Policy` JSON (already supported), code controllers become a demo-only path. |
| Sat 18:00 | Is watching a fix understandable without explanation? | Spend the evening on the tray and labels, drop WP7. |

## WP8 · Submission

| Item | Owner | Done |
|---|---|---|
| README: what it is, run commands, fixture mode, architecture sketch, credits, disclosure note, measured results | | |
| `BUILD_LOG.md` complete, screen recordings collected | | |
| Public GitHub repo, no secrets in history | | |
| Description ≤ 180 characters (`07-steering.md` §4, adjust to code controllers) | | |
| Video with a team member speaking, four parts per `01-rules.md` | | |
| Two redacted screenshots per builder (Usage, Savings) | | |
| "How we used Nexus" text: build through OpenCode on Nexus, and runtime controller generation through `auto` | | |
| Every member ticks ready; one submits; confirmation saved | | |
