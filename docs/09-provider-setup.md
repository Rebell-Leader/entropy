# Fireworks / Nexus setup (WP0)

Do this tonight, every builder on their own account. Commands are from the Fireworks docs as read on 2026-12-17; some pages were stored copies from mid-November, so trust `nexus --help` over this file if they differ. Write every result into `docs/decisions.md`.

## A. Coding harness (each builder)

| # | Step | Command / place | Pass |
|---|---|---|---|
| 1 | Install the Nexus CLI. Needs Node.js 22+, git, bash. | `curl -fsSL https://nexus.fireworks.ai/install.sh \| bash` [N1] | `nexus --help` works |
| 2 | Sign in with the email you registered for the event | `nexus login` [N1] | Browser flow completes |
| 3 | Open-weight only category: limit Auto to Fireworks open models | `nexus auto --providers fireworks` [N2][N3] | `nexus auto` shows it |
| 3b | Open + closed category instead: save your own key | `nexus auto --anthropic-api-key` or `--openai-api-key` [N2] | `nexus auto` lists the key |
| 4 | Connect OpenCode. Writes `~/.config/opencode/opencode.json`, snapshot kept in `~/.nexus/opencode/`. | `nexus opencode` then `nexus opencode status` [N1] | Status shows provider and model |
| 5 | Restart OpenCode, pick the model | `/models` → `fireworks-ai/auto` [N1] | |
| 6 | Verify headless | `opencode run -m fireworks-ai/auto "hello"` [N1] | Answers |
| 7 | Do one real task in the repo (WP1 step 1) | | Analytics → Usage shows it |
| 8 | Today's challenge on the event dashboard | event site [E1] | Submitted before midnight |

Undo: `nexus opencode off` restores the config [N1].

## B. Runtime key (one person, the model owner)

| # | Step | How | Record |
|---|---|---|---|
| 1 | Create an API key | nexus.fireworks.ai/settings/api-keys [N4] | Key stored in a local `.env`, never committed |
| 2 | Call Nexus Auto | `curl https://api.fireworks.ai/inference/v1/chat/completions -H "Authorization: Bearer $FIREWORKS_API_KEY" -H "Content-Type: application/json" -d '{"model":"auto","messages":[{"role":"user","content":"Say pong in one word."}]}'` [N5] | HTTP status, response `model` field |
| 3 | Same call with `"stream": true` and a prompt that asks for a 60-line JavaScript function | | Time to first token, tokens per second, served model |
| 4 | Three of those in parallel | | Any 429, per-call latency |
| 5 | Try the explicit Ultra-fast id `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` [N6] | | Works or 404. If 404, there is no pinned-model path on this plan and the app uses `auto` only. |
| 6 | Look at Analytics → Usage after steps 2–5 | Nexus dashboard | Whether API calls from a script are counted and what they cost against the plan |

## C. What the docs say, and what they do not

| Fact | Source |
|---|---|
| `auto` picks a model per user turn; the chosen model handles the whole turn | N2 |
| Without Anthropic/OpenAI credentials, `auto` uses Fireworks open models | N5 |
| Open models behind Auto: Kimi K3 (+fast), GLM 5.3 (+fast, +flash), DeepSeek V4.1 Flash | N2 |
| The response `model` field names the serving model | N5, N2 |
| Nexus Auto is US-region only; accounts set to another region are rejected | N2 |
| Pro and Team plans do not include general open-model access by pinned id; that is an Enterprise feature. Expect step B5 to fail on the event plan. | N1 |
| Ultra-fast ids exist for DeepSeek V4.1 Flash 1017 and Kimi K3.1 Pro (preview) | N6 |
| In the event, Ultra-fast is "enabled automatically for eligible open-weight calls" | E1 |
| Not documented: whether a Nexus key may serve an application's own calls, the rate limits for that, and whether Ultra-fast applies to API calls with `auto` | N4 |

Because of the last row, treat runtime calls as scarce until measured: fixture provider by default in development, live calls only when testing WP4, a hard daily cap on the server.

## D. Ask on Discord tonight

1. May the app call `model: "auto"` with a builder's Nexus key at runtime, and does that count against the plan's usage?
2. Does Ultra-fast apply to those calls once unlocked?
3. Q1, Q3, Q4 from `01-rules.md`.
4. When is Friday's prototype showcase and how do we show something?

## Sources

- N1 https://docs.fireworks.ai/nexus/harnesses/opencode.md
- N2 https://docs.fireworks.ai/nexus/auto
- N3 https://fireworks.ai/nexus
- N4 https://docs.fireworks.ai/nexus/manual-setup.md
- N5 https://docs.fireworks.ai/ecosystem/firerouter/quickstart
- N6 https://docs.fireworks.ai/serverless/serverless-modes
- E1 https://ultra-fast-buildathon.fireworks.ai/
