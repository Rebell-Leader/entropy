# Hackathon rules and facts

Checked 2026-12-17. Sources: [S1] event page, [S2] what-to-submit, [S3] waiver, [S4] prize page, [S5] HackerSquad guide. Links at the bottom. Official pages win over this file.

## Dates

| What | When (UTC) | Munich (CET) |
|---|---|---|
| Build window opened | Mon 14 Dec | |
| Prototype showcase, submissions open | Fri 18 Dec | |
| Submission walkthrough | Sat 19 Dec 03:00 | 04:00 |
| Submission office hours | Sun 20 Dec 18:00 | 19:00 |
| **Submissions due** | **Mon 21 Dec 04:59** | **Mon 05:59** |
| Wrap-up / judging | Mon 21 Dec 18:00 / 18:30 | 19:00 / 19:30 |

ENTROPY.md §12 says 07:59 UTC. That is the HackerSquad "event ends" time [S5]. The event page, the submit page and the waiver all say Sun 20 Dec 8:59 PM PST = Mon 04:59 UTC [S1][S2][S3]. Plan for 04:59 UTC. Team target: submitted Sun 20 Dec 20:00 CET.

## Requirements

| Rule | Detail | Source |
|---|---|---|
| New project | Started in the build window, built with Nexus | S1, S3 |
| Nexus use | Real usage required. Sign-up alone does not count. No minimum amount. Extra spend earns no points. | S3 |
| Proof | Each builder uploads two redacted screenshots from their own account: Analytics → Usage, then Savings. Plus a text on how Nexus was used. | S2 |
| Linkage | Organizers must be able to link registered account, Nexus usage and the project. Each builder registers with their Nexus email. | S3 |
| Deliverables | Description ≤ 180 characters, public GitHub repo, demo, demo video | S2 |
| Video | Human speaker required. Native language allowed. AI voiceover = ineligible. No length limit stated. | S1, S2 |
| Video structure (suggested) | 1 problem and audience · 2 design and how Nexus + agent + model were used · 3 working run with a real input and result · 4 "My favorite feature about Fireworks Nexus is…" with an example | S2 |
| Submit flow | Every member ticks "I'm ready to submit", then one builder submits | S2 |
| Team | Solo or up to five [S1]. Waiver says limits "pending" [S3]. | S1, S3 |
| One entry | One track and one model option per project | S1, S3 |
| Disclosure | Identify starting libraries/models/datasets. Disclose prior work, outside assistance and generated components that materially contributed. Team must be able to explain its work. | S3 |
| Eligibility | 18+. Excludes sanctioned persons and people located in Belarus, Russia, Ukraine, Syria, Cuba, North Korea, Iran, Crimea, Donetsk, Luhansk. Every member must qualify. | S3 |
| Exclusion grounds | Fabricated usage, plagiarism, ineligible project, material misrepresentation | S3 |
| Secrets | Never send API keys as proof. Remove credentials from demos. | S3 |

## Tracks, judging, prizes

| Track | Judged on | 1st / 2nd / 3rd (per model category) |
|---|---|---|
| Indie | Nexus use (required), originality, ambition, works end to end | $11K / $4K / $3K |
| Startup | Nexus use (required), technical execution, customers could use it tomorrow | $16K / $7K / $4K |

Each track has two model categories with separate podiums: open-weight only, and open + closed weights [S4]. A further $10K in special prizes is listed without breakdown [S4]. No weights or rubric are published [S1][S5].

## Tooling facts

| Item | Fact | Source |
|---|---|---|
| Harness | Any coding agent. `nexus claude`, `nexus codex`, `nexus opencode` | S1 |
| Open-weight only | `nexus auto --providers fireworks` | N1 |
| Nexus Auto | Model id `auto`, picks a model per turn | N2 |
| Docs naming | Parts of the docs call the CLI FireConnect (`fireconnect opencode on`). Use the command from the kickoff email. | N3 |
| Accounts | A Nexus account is separate from a Fireworks platform account | N2 |
| Credits | 7 days Nexus Pro free, or $40 credits for existing Nexus accounts | S1 |
| Ultra-fast | Enabled automatically for eligible open-weight calls inside Nexus | S1 |

## Open questions for organizers (ask on Discord today)

| # | Question | Why |
|---|---|---|
| Q1 | Is planning/design help from a non-Nexus model allowed in the open-weight-only category if all code is written through Nexus and the help is disclosed? | Waiver requires disclosure but does not say whether it is permitted [S3] |
| Q2 | Does the Nexus Pro/credit grant cover runtime API calls from our app, or do we need a separate Fireworks platform key and budget? | Accounts are separate [N2] |
| Q3 | Video length limit and format? | Not published [S2][S5] |
| Q4 | Does the demo need a public hosted URL, or is repo + video enough? | Submit page says "a demo" [S2] |

## Sources

- S1 https://ultra-fast-buildathon.fireworks.ai/
- S2 https://ultra-fast-buildathon.fireworks.ai/what-to-submit
- S3 https://ultra-fast-buildathon.fireworks.ai/waiver
- S4 https://ultra-fast-buildathon.fireworks.ai/prize
- S5 https://hackersquad.io/events/fireworks-ultra-fast-buildathon/resources
- N1 https://fireworks.ai/nexus
- N2 https://docs.fireworks.ai/nexus
- N3 https://docs.fireworks.ai/ecosystem/fireconnect/opencode.md

## Added 17 Dec evening

- The model option is not "open models required". There are two categories with equal prizes: open-weight only, and open + closed via Nexus Auto with your own Claude/Codex subscription or keys [S1][S4]. The option is chosen at registration and can be changed later [S1].
- Deadline re-checked on the event page: 04:59 UTC. HackerSquad shows 07:59 UTC. Use 04:59.
- Ultra-fast for your account may depend on the daily challenges. The event page only says challenges earn "Nexus Resets" [S1]; the link to Ultra-fast comes from another team's notes (https://github.com/RavaniRoshan/fireworks-ultra-fast-buildathon) and is unverified. Check in WP0.

## Organizer update, 2026-12-18 (as relayed by Airat from the organizers' announcement)

- Wait for the official submission instructions before uploading the project and the demo video.
- AI-generated videos and AI-generated voices are not permitted in submissions or demos. Record the demo with your own voice, in any language.

Consequences: no submission before the instructions arrive; the video is real screen and camera footage with a team member speaking; no synthetic voice, avatar or generated footage, including for cut-aways.
