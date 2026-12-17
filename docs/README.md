# ENTROPY · project foundation

Written 2026-12-17. Read in this order.

| File | Content |
|---|---|
| `../ENTROPY.md` | Game design baseline (v0.1, 15 Dec). Still valid for player experience, visual language, video script. |
| `01-rules.md` | Hackathon facts with sources. Corrects the deadline in ENTROPY.md. |
| `02-analysis.md` | Assessment of the idea, risks, and the decisions that change ENTROPY.md. |
| `03-architecture.md` | Extended design: runtime, modules, search loop, model I/O, UI, XR, deploy, experiments. |
| `04-domain-model.md` | Types, tick order, invariants, commands, policy language. |
| `05-stack.md` | Libraries (versions checked on npm 2026-12-17) and projects to learn from. |
| `06-build-plan.md` | Schedule, work packages, gates. Rewritten for option A. |
| `07-steering.md` | Field review, win assessment, steering changes. Overrides `06` where noted. |
| `08-code-controllers.md` | Option A: controller contract, hosts, sandbox rules, model call. Authoritative over `03`, `04`, `07`. |
| `09-provider-setup.md` | Nexus CLI, OpenCode, runtime key tests (WP0). |
| `../build/` | One agent brief per work package. Start with `build/README.md`. |
| `../AGENTS.md` | Standing rules for the coding agent. |

Precedence: `01`–`06` override `ENTROPY.md` where they conflict. The conflicts are listed in `02-analysis.md` §3.

Provenance: these planning documents were drafted with Claude (Anthropic) outside Nexus, from the team's ENTROPY.md and the public event pages. No application code was produced that way. The event waiver asks teams to disclose outside assistance that materially contributed, so keep this note and repeat it in the repository README. See `01-rules.md` open question Q1.
