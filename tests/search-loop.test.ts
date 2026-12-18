/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import type {
  Briefing,
  Controller,
  Envelope,
  ProposeResult,
  Provider,
  Scenario,
  SimHost,
  WorldState,
} from '../src/contracts';
import { NodeRolloutHost } from '../src/hosts';
import { runSearchLoop } from '../src/search';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, fork, tick } from '../src/sim';
import { FixtureProvider } from '../server/fixtures/provider';

const fixtureSources = import.meta.glob('../server/fixtures/controllers/*.js', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const congestionSource = fixtureSources['../server/fixtures/controllers/congestion.js'];
if (congestionSource === undefined) throw new Error('missing congestion.js');
const congestionHeuristic: Controller = {
  kind: 'code',
  code: congestionSource,
};

class MemorySimHost implements SimHost {
  readonly controllers = new Map<string, Controller>();
  private listeners: ((state: WorldState) => void)[] = [];
  bumpRevisionBeforeSystemCommand = false;

  constructor(
    private readonly scenario: Scenario,
    public world: WorldState,
  ) {}

  async start(): Promise<void> {}
  async register(id: string, controller: Controller): Promise<{ ok: boolean; reason: string | null }> {
    this.controllers.set(id, controller);
    return { ok: true, reason: null };
  }
  async command(env: Envelope) {
    if (env.cmd.kind === 'set_controller' && this.bumpRevisionBeforeSystemCommand) {
      const sneak = applyCommand(this.scenario, this.world, {
        id: `sneak-${env.id}`,
        expectedRevision: null,
        cmd: { kind: 'add_units', count: 1 },
      });
      if (!sneak.ok) throw new Error(sneak.reason);
      this.emit();
    }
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

function closedWorld(): WorldState {
  const world = fork(buildSplitRiverWarmStart(1));
  const result = applyCommand(splitRiverScenario, world, {
    id: 'close-central',
    expectedRevision: null,
    cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
  });
  if (!result.ok) throw new Error(result.reason);
  // Apply the pending closure (effective at tick + 1) so the snapshot shows
  // the active effect and crossing state.
  tick(splitRiverScenario, world, { aetherite: null }, () => ({}));
  tick(splitRiverScenario, world, { aetherite: null }, () => ({}));
  // Simulate that the player cooldown has elapsed before the search command.
  world.lastPlayerCommandTick = -1000;
  return world;
}

describe('search loop (WP3 step 6)', () => {
  it('commits the best valid candidate after a closure and can commit after the first generation', async () => {
    const host = new MemorySimHost(splitRiverScenario, closedWorld());
    const rolloutHost = new NodeRolloutHost(splitRiverScenario);
    const provider = new FixtureProvider({ delayMs: 2 });
    const result = await runSearchLoop({
      scenario: splitRiverScenario,
      simHost: host,
      rolloutHost,
      provider,
      heuristic: congestionHeuristic,
      horizon: 2400,
      maxGenerations: 2,
      providerCalls: 1,
      mutations: 0,
    });

    expect(result.status).toBe('committed');
    expect(result.commits.length).toBeGreaterThanOrEqual(1);
    expect(result.commit).not.toBeNull();
    expect(result.commit!.result.ok).toBe(true);
    expect(result.commit!.envelope.expectedRevision).toBe(1);
    expect(result.best).not.toBeNull();
    expect(result.best?.status).toBe('winner');
    expect(result.commit!.confirm.winner.exports).toBeGreaterThanOrEqual(
      result.commit!.confirm.incumbent.exports + 1,
    );
    const repeatedHeuristic = result.candidates.find(
      (candidate) => candidate.id === 'g2-heuristic',
    );
    expect(repeatedHeuristic?.status).toBe('stale');
    expect(repeatedHeuristic?.rollout).toBeNull();
    expect(
      result.candidates.some(
        (candidate) => candidate.status === 'stale' && candidate.rollout === null,
      ),
    ).toBe(true);
    expect(host.controllers.has(result.commit!.controllerId)).toBe(true);
    expect(result.logs.some((record) => record.type === 'run.start')).toBe(true);
    expect(result.logs.some((record) => record.type === 'search.generation')).toBe(true);
    expect(result.logs.some((record) => record.type === 'controller.register')).toBe(true);
    expect(
      result.logs.filter((record) => record.type === 'controller.commit').length,
    ).toBe(result.commits.length);

    const commitIndex = result.logs.findIndex((record) => record.type === 'controller.commit');
    const generationLogs = result.logs.filter(
      (record) => record.type === 'search.generation',
    );
    if (generationLogs.length > 1) {
      expect(commitIndex).toBeGreaterThanOrEqual(0);
      expect(commitIndex).toBeLessThan(result.logs.indexOf(generationLogs[1]!));
    }
    rolloutHost.dispose();
  });

  it('aborts an in-flight search attempt when a command changes the revision, then restarts', async () => {
    const host = new MemorySimHost(splitRiverScenario, closedWorld());
    const rolloutHost = new NodeRolloutHost(splitRiverScenario);
    const base = new FixtureProvider({ delayMs: 80 });
    const signals: AbortSignal[] = [];
    let calls = 0;
    const provider: Provider = {
      id: 'fixture',
      async propose(briefing: Briefing, n: number, signal: AbortSignal): Promise<ProposeResult> {
        calls += 1;
        signals.push(signal);
        if (calls === 1) {
          setTimeout(() => {
            void host.command({
              id: 'mid-search-command',
              expectedRevision: null,
              cmd: { kind: 'add_units', count: 1 },
            });
          }, 10);
        }
        return base.propose(briefing, n, signal);
      },
    };

    const result = await runSearchLoop({
      scenario: splitRiverScenario,
      simHost: host,
      rolloutHost,
      provider,
      heuristic: congestionHeuristic,
      horizon: 1200,
      maxGenerations: 1,
      providerCalls: 1,
      mutations: 0,
    });

    expect(signals[0]!.aborted).toBe(true);
    expect(result.abortedAttempts).toBe(1);
    expect(result.attempts).toBe(2);
    expect(result.revision).toBe(2);
    expect(calls).toBeGreaterThanOrEqual(2);
    rolloutHost.dispose();
  });

  it('rejects a stale commit with stale_revision and logs no commit', async () => {
    const host = new MemorySimHost(splitRiverScenario, closedWorld());
    host.bumpRevisionBeforeSystemCommand = true;
    const rolloutHost = new NodeRolloutHost(splitRiverScenario);
    const result = await runSearchLoop({
      scenario: splitRiverScenario,
      simHost: host,
      rolloutHost,
      provider: new FixtureProvider({ delayMs: 0 }),
      heuristic: congestionHeuristic,
      horizon: 1200,
      maxGenerations: 1,
      providerCalls: 1,
      mutations: 0,
    });

    expect(result.status).toBe('stale');
    expect(result.reason).toBe('stale_revision');
    expect(result.commit).toBeNull();
    expect(result.commitAttempt?.result).toEqual({ ok: false, reason: 'stale_revision' });
    expect(result.best?.status).toBe('stale');
    expect(result.logs.some((record) => record.type === 'controller.commit')).toBe(false);
    expect(
      result.logs.some((record) => record.type === 'controller.commit_rejected'),
    ).toBe(true);
    rolloutHost.dispose();
  });

  it('returns aborted when the external signal is already aborted', async () => {
    const host = new MemorySimHost(splitRiverScenario, closedWorld());
    const rolloutHost = new NodeRolloutHost(splitRiverScenario);
    const controller = new AbortController();
    controller.abort();
    const result = await runSearchLoop({
      scenario: splitRiverScenario,
      simHost: host,
      rolloutHost,
      provider: new FixtureProvider({ delayMs: 0 }),
      heuristic: congestionHeuristic,
      horizon: 1200,
      maxGenerations: 1,
      providerCalls: 1,
      mutations: 0,
      signal: controller.signal,
    });
    expect(result.status).toBe('aborted');
    expect(result.reason).toBe('cancelled');
    rolloutHost.dispose();
  });
});
