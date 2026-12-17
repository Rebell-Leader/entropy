import { readFileSync } from 'node:fs';
import type {
  Controller,
  Envelope,
  Scenario,
  SimHost,
  WorldState,
} from '../src/contracts';
import { NodeRolloutHost } from '../src/hosts';
import { runSearchLoop } from '../src/search';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, fork, hash, tick } from '../src/sim';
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

const result = await runSearchLoop({
  scenario: splitRiverScenario,
  simHost: host,
  rolloutHost,
  provider: new FixtureProvider({ delayMs: 5 }),
  horizon: HORIZON,
  maxGenerations: 1,
  providerCalls: 1,
  mutations: 3,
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
const incumbentExports = result.incumbent?.rollout.exports ?? 0;
const winnerExports = winner?.rollout?.exports ?? 0;
console.log('same-snapshot baselines (horizon 2400):');
console.log(`  incumbent (default policy): ${incumbentExports} exports`);
console.log(`  congestion.js heuristic:    ${congestionBaseline.summary.exports} exports`);
console.log(
  `  winner (${winner?.origin ?? 'none'} ${winner?.controller.kind ?? '-'}): ${winnerExports} exports`,
);
console.log('');

if (result.commit !== null) {
  const commitTick = (result.logs.find((record) => record.type === 'controller.commit') as
    | { tick: number }
    | undefined)?.tick;
  const winnerConfirm = result.commit.confirm.winner.exports;
  const incumbentConfirm = result.commit.confirm.incumbent.exports;
  console.log(
    `[tick ${commitTick ?? searchSnapshot.tick}] commit candidate=${result.commit.candidateId} controller=${result.commit.controllerId}`,
  );
  console.log(`result: ${result.status} (expectedRevision=${result.commit.envelope.expectedRevision})`);
  console.log(`exports before: ${exportsBeforeClosure} (live at closure)`);
  console.log(
    `exports after (forecast, horizon 2400): +${winnerConfirm} winner vs +${incumbentConfirm} incumbent; total ${exportsBeforeClosure + winnerConfirm}`,
  );
} else {
  console.log(`result: ${result.status}${result.reason === null ? '' : ` (${result.reason})`}`);
  console.log(`exports before: ${exportsBeforeClosure}; no commit; winner forecast ${winnerExports}`);
}

rolloutHost.dispose();
host.dispose();
