# WP4 · Server and the live provider

Goal: `/api/propose` returns controller source written by Nexus Auto, and the search loop uses it.
Spec: `08` §6, `03` §5 "Cost guard" and §8, `docs/09-provider-setup.md`.

| Step | Do | Acceptance |
|---|---|---|
| 1 | `server/`: Hono app on Node, `GET /api/health`, static file serving of `dist/`, `.env.example` with `FIREWORKS_API_KEY`, `MODEL_RUNTIME=auto`, `DAILY_TOKEN_BUDGET`, `PROVIDER_DEFAULT=fixture`. | Server starts with no key and reports `fixture` |
| 2 | `npm run probe`: steps B2–B4 of `09`, printing status, served model, time to first token, tokens per second, parallel behavior. | Table printed, pasted into `docs/decisions.md` |
| 3 | Prompt builder: system message from the scenario and the two example fixtures; user message from a `Briefing`, parent source, rejection reasons, variant line. Snapshot test of the built prompt. | System message is byte-identical across calls for one scenario |
| 4 | `POST /api/propose`: validate body with Zod (≤ 16 KB, `n` ≤ 3), call the model with streaming, measure timings, extract the fenced block and the two header comments, return `ProposeResult`. Provider `fixture` answers from files. | Unit tests for extraction: normal, no block, two blocks, prose around the block |
| 5 | Limits: per-IP rate limit, in-memory daily token budget, both falling back to `fixture` with a flag in the response. Key never logged. | Tests for both fallbacks. `grep` of `dist/` finds no key |
| 6 | Wire an HTTP `Provider` into the search loop. Run 20 live proposals through `NodeRolloutHost`; log pass rate per rule and served models. | Numbers in `docs/decisions.md`. Gate: ≥ 50% pass X2–X8 |
| 7 | If the gate fails: improve the prompt (shorter contract, explicit banned list, a third example) and rerun. Two attempts, then report. | Decision recorded |

Out of scope: `/api/command`, `/api/transcribe` (WP6).
