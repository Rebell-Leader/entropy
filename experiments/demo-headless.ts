import { existsSync, readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import type {
  Controller,
  Envelope,
  Scenario,
  SimHost,
  WorldState,
} from '../src/contracts';
import { HttpProvider, NodeRolloutHost } from '../src/hosts';
import { runSearchLoop, type SearchLogRecord } from '../src/search';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, defaultSettings, fork, hash, tick } from '../src/sim';
import { createApp, type ServerEnv } from '../server/app';
import { FixtureProvider } from '../server/fixtures/provider';

const HORIZON = 2400;
const PHYSICS = { aetherite: null };
const CONTROLLER_DIR = new URL('../server/fixtures/controllers/', import.meta.url);

class HeadlessSimHost implements SimHost {
  readonly controllers = new Map<string, Controller>();
  private listeners: ((state: WorldState) => void)[] = [];

  constructor(
    private readonly scenario: Scenario,
    public world: WorldState,
  ) {}

  async start(): Promise<void> {}
  async register(
    id: string,
    controller: Controller,
  ): Promise<{ ok: boolean; reason: string | null }> {
    this.controllers.set(id, controller);
    return { ok: true, reason: null };
  }
  async command(env: Envelope) {
    const result = applyCommand(this.scenario, this.world, env);
    if (env.cmd.kind !== 'set_controller') this.emit();
    return result;
  }
  onState(cb: (state: WorldState) => void): () => void {
    this.listeners.push(cb);
    return () => {
      const index = this.listeners.indexOf(cb);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }
  async snapshot(): Promise<WorldState> {
    return fork(this.world);
  }
  setSpeed(): void {}
  dispose(): void {
    this.listeners = [];
  }
  emit(): void {
    for (const listener of this.listeners) listener(fork(this.world));
  }
}

const live = process.argv.includes('--live');
const commandStart = performance.now();
let liveServer: ReturnType<typeof serve> | null = null;
let liveBaseUrl = '';
if (live) {
  if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  }
  const env = {
    ...process.env,
    PROVIDER_DEFAULT: 'live',
    DAILY_TOKEN_BUDGET: process.env.DAILY_TOKEN_BUDGET ?? '1000000',
  } as ServerEnv;
  const app = createApp({ env });
  const port = await new Promise<number>((resolve) => {
    liveServer = serve({ fetch: app.fetch, port: 0 }, (info) => resolve(info.port));
  });
  liveBaseUrl = `http://127.0.0.1:${port}`;
}

const world = fork(buildSplitRiverWarmStart(1));
const exportsBeforeClosure = world.exports;
const closeCommand = applyCommand(splitRiverScenario, world, {
  id: 'demo-close-central',
  expectedRevision: null,
  cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
});
if (!closeCommand.ok) throw new Error(`close_crossing rejected: ${closeCommand.reason}`);
const closureTick = closeCommand.effectiveTick;

// Advance until the pending closure is active so the search snapshot sees it.
tick(splitRiverScenario, world, PHYSICS, () => ({}));
tick(splitRiverScenario, world, PHYSICS, () => ({}));
world.lastPlayerCommandTick = -1000;

const host = new HeadlessSimHost(splitRiverScenario, world);
const rolloutHost = new NodeRolloutHost(splitRiverScenario);
const searchSnapshot = fork(world);
const congestionBaseline = await rolloutHost.evaluate({
  snapshot: fork(searchSnapshot),
  controller: {
    kind: 'code',
    code: readFileSync(new URL('congestion.js', CONTROLLER_DIR), 'utf8'),
  },
  horizon: HORIZON,
});
if (!congestionBaseline.ok) {
  throw new Error(`congestion baseline rejected: ${congestionBaseline.reason}`);
}
const incumbentBaseline = await rolloutHost.evaluate({
  snapshot: fork(searchSnapshot),
  controller: {
    kind: 'policy',
    policy: {
      v: 1,
      name: 'default',
      base: defaultSettings(splitRiverScenario),
      rules: [],
    },
  },
  horizon: HORIZON,
});
if (!incumbentBaseline.ok) {
  throw new Error(`incumbent baseline rejected: ${incumbentBaseline.reason}`);
}

const congestionSource = readFileSync(new URL('congestion.js', CONTROLLER_DIR), 'utf8');
const commitWallTimes: number[] = [];
const onLog = live
  ? (record: SearchLogRecord): void => {
      if (record.type === 'controller.commit') {
        commitWallTimes.push((performance.now() - commandStart) / 1000);
      }
    }
  : undefined;
const result = await runSearchLoop({
  scenario: splitRiverScenario,
  simHost: host,
  rolloutHost,
  provider: live ? new HttpProvider({ baseUrl: liveBaseUrl, id: 'live' }) : new FixtureProvider({ delayMs: 5 }),
  heuristic: { kind: 'code', code: congestionSource },
  horizon: HORIZON,
  maxGenerations: live ? 3 : 2,
  providerCalls: 3,
  mutations: live ? 8 : 2,
  onLog,
});

console.log('ENTROPY headless demo · Split River Works · seed 1');
console.log(
  `snapshot: tick=${searchSnapshot.tick} revision=${searchSnapshot.revision} hash=${hash(searchSnapshot)} exports=${searchSnapshot.exports}`,
);
console.log(`[tick ${closureTick}] command close_crossing bridge_central 600 ticks (accepted)`);
console.log(`[tick ${searchSnapshot.tick}] search start (provider=${result.logs[0]?.type === 'run.start' ? (result.logs[0] as { provider: string }).provider : 'fixture'})`);
console.log('');

console.log('candidates (rollout from the search snapshot, horizon 2400):');
for (const candidate of result.candidates) {
  const forecast = candidate.rollout === null ? '-' : String(candidate.rollout.exports);
  const detail =
    candidate.status === 'invalid' && candidate.invalidReason !== null
      ? ` reason=${candidate.invalidReason}`
      : candidate.diagnosis !== null
        ? ` diagnosis=${candidate.diagnosis}`
        : '';
  console.log(
    `  ${candidate.id.padEnd(22)} origin=${candidate.origin.padEnd(9)} status=${candidate.status.padEnd(9)} forecast=${forecast.padStart(3)}${detail}`,
  );
}
console.log('');

const winner = result.best;
const winnerExports = winner?.rollout?.exports ?? 0;
console.log('same-snapshot baselines (horizon 2400):');
console.log(`  incumbent (default policy): ${incumbentBaseline.summary.exports} exports`);
console.log(`  congestion.js heuristic:    ${congestionBaseline.summary.exports} exports`);
console.log(
  `  winner (${winner?.origin ?? 'none'} ${winner?.controller.kind ?? '-'}): ${winnerExports} exports`,
);
console.log('');

console.log(`result: ${result.status} · improvements=${result.improvements} generations=${result.generations}`);
if (result.commits.length > 0) {
  console.log('commits:');
  for (let i = 0; i < result.commits.length; i++) {
    const commit = result.commits[i]!;
    const wall = commitWallTimes[i];
    const wallPrefix = wall === undefined ? '' : `[+${wall.toFixed(2)}s] `;
    console.log(
      `  ${wallPrefix}[tick ${commit.tick}] commit candidate=${commit.candidateId} controller=${commit.controllerId} (expectedRevision=${commit.envelope.expectedRevision})`,
    );
    console.log(
      `    confirm winner=+${commit.confirm.winner.exports} incumbent=+${commit.confirm.incumbent.exports}`,
    );
  }
  const finalCommit = result.commits[result.commits.length - 1]!;
  console.log(`exports before: ${exportsBeforeClosure} (live at closure)`);
  console.log(
    `exports after (forecast, horizon 2400): +${finalCommit.confirm.winner.exports} winner vs +${finalCommit.confirm.incumbent.exports} incumbent; total ${exportsBeforeClosure + finalCommit.confirm.winner.exports}`,
  );
  console.log(
    `final forecast: +${finalCommit.confirm.winner.exports} (winner ${result.best?.id ?? 'none'}) vs congestion.js heuristic +${congestionBaseline.summary.exports}`,
  );
} else {
  console.log(`exports before: ${exportsBeforeClosure}; no commit; winner forecast ${winnerExports}`);
  console.log(
    `final forecast: +${winnerExports} vs congestion.js heuristic +${congestionBaseline.summary.exports}`,
  );
}
if (live) {
  console.log(`wall_seconds_total: ${((performance.now() - commandStart) / 1000).toFixed(2)}`);
}

rolloutHost.dispose();
host.dispose();
if (liveServer !== null) liveServer.close();
