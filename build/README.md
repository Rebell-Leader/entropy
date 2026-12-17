# Build package

One brief per work package. Each brief is cut into steps that fit one agent session.

## How to run a session

1. Open the repo in OpenCode connected through Nexus (`docs/09-provider-setup.md`). Start screen recording.
2. Paste the prompt below with the brief and step filled in.
3. When the agent stops: read the diff, run `npm run check` yourself, commit with the WP and step in the message.
4. Check that the agent appended to `BUILD_LOG.md`. Add what it missed.

```
Read AGENTS.md, docs/README.md and build/<BRIEF>.md.
Do step <N> of that brief and nothing else.
Read the sections of docs/04-domain-model.md and docs/08-code-controllers.md that the step names before writing code.
Write tests first where the step lists acceptance tests.
Run `npm run check` until it is green.
Append an entry to BUILD_LOG.md.
Then stop and report: files changed, tests added, anything in the spec that was unclear.
```

## Rules for the humans

- One step per session. Small scopes are where open models are reliable.
- If a step fails twice, split it or write the failing test by hand and ask for the fix only.
- Never let two sessions edit `src/sim` at the same time. `src/web` and `server` can run in parallel with it.
- A spec question goes into `docs/decisions.md` and gets an answer from a human before the next session.

## Folder layout the briefs assume

```
src/contracts   types and Zod schemas
src/sim         pure simulation
src/scenarios   Split River Works, test scenario, warm start
src/search      rollout, ranking, mutation, loop, static code checks
src/hosts       LocalSimHost, LocalRolloutHost, NodeRolloutHost, WorkerSimHost, WorkerRolloutHost, compile.ts, *.worker.ts
src/web         React app
server          Hono app, prompts, providers, fixtures
experiments     Node scripts
tests           Vitest
```

npm scripts: `dev`, `server`, `build`, `typecheck`, `test`, `check`, `bench:sim`, `calibrate`, `demo:headless`, `probe`, `exp`.

## Unattended runner

`bash build/run.sh` from the repo root works through `build/QUEUE.txt`: one OpenCode run per step, then `npm run check`, one repair attempt on failure, commit on green. It stops at `PAUSE` lines, on a failed repair (`build/BLOCKED.md`), or when `build/STOP` exists. Notes in `build/STEER.md` are added to the next step's prompt and then archived in `build/steer-log/`. Agent edits to `docs/`, `AGENTS.md` and the briefs are reverted. Set `MODEL=...` if your OpenCode model id differs.
