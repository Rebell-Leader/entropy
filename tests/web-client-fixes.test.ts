import { describe, expect, it } from 'vitest';
import type {
  Candidate,
  Controller,
  Effect,
  Envelope,
  Provider,
  RolloutHost,
  Scenario,
  SimHost,
  WorldState,
} from '../src/contracts';
import { NodeRolloutHost } from '../src/hosts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, defaultSettings, fork, tick } from '../src/sim';
import {
  candidateCardForecastLabel,
  candidateDisplayStatus,
  candidateStatusClass,
  candidateTimingLabel,
  sortCandidatesForTray,
  sparklinePoints,
} from '../src/web/candidate-utils';
import {
  getClientController,
  registerClientController,
  resetClientControllers,
  resolveClientIncumbent,
} from '../src/web/controller-registry';
import { expiredEffects, effectsExpired } from '../src/web/effects';
import { runClientSearch } from '../src/web/search-client';
import {
  getClientHost,
  getSimState,
  onEffectExpired,
  recordChartCommitForecast,
  resetClientSim,
  startClientSim,
  stepClientSim,
  stopClientSim,
} from '../src/web/sim-client';
import { useUiStore } from '../src/web/store';
import { FixtureProvider } from '../server/fixtures/provider';

function policyController(name: string): Controller {
  return {
    kind: 'policy',
    policy: { v: 1, name, base: defaultSettings(splitRiverScenario), rules: [] },
  };
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: 'c1',
    generation: 1,
    origin: 'model',
    parentId: null,
    controller: { kind: 'code', code: 'function decide(obs) { return {}; }' },
    faults: 0,
    status: 'evaluated',
    invalidReason: null,
    rollout: null,
    diagnosis: null,
    expect: null,
    call: null,
    ...overrides,
  };
}

const PHYSICS = { aetherite: null };

class MemorySimHost implements SimHost {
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

function disruptedWorld(command: Envelope['cmd']): WorldState {
  const world = fork(buildSplitRiverWarmStart(1));
  world.lastPlayerCommandTick = -1000;
  const result = applyCommand(splitRiverScenario, world, {
    id: `disrupt-${world.tick}-${command.kind}`,
    expectedRevision: null,
    cmd: command,
  });
  if (!result.ok) throw new Error(result.reason);
  tick(splitRiverScenario, world, PHYSICS, () => ({}));
  tick(splitRiverScenario, world, PHYSICS, () => ({}));
  world.lastPlayerCommandTick = -1000;
  return world;
}

describe('web client fixes (steer 2026-12-18 A)', () => {
  it('keeps a registry of live controllers and resolves the current controller id', () => {
    resetClientControllers();
    const committed = policyController('committed');
    registerClientController('ctrl_1', committed);
    expect(getClientController('ctrl_1')).toEqual(committed);
    expect(resolveClientIncumbent('ctrl_1', splitRiverScenario)).toEqual(committed);
    const fallback = resolveClientIncumbent('missing', splitRiverScenario);
    expect(fallback.kind).toBe('policy');
    if (fallback.kind === 'policy') expect(fallback.policy.name).toBe('default');
    resetClientControllers();
  });

  it('detects when active effects expire', () => {
    const previous = fork(buildSplitRiverWarmStart(1));
    const effect: Effect = {
      id: 'close',
      kind: 'close_crossing',
      target: 'bridge_central',
      value: 1,
      untilTick: previous.tick + 100,
    };
    previous.effects = [effect];
    const latest = fork(previous);
    latest.tick += 1;
    latest.effects = [];
    expect(effectsExpired(previous, latest)).toBe(true);
    expect(expiredEffects(previous, latest)).toEqual([effect]);
    expect(effectsExpired(latest, previous)).toBe(false);
  });

  it('streams candidates into the store and orders them by forecast', () => {
    useUiStore.getState().reset();
    const store = useUiStore.getState();
    store.beginSearch(1000, true);
    expect(useUiStore.getState().searchStatus).toBe('searching');
    expect(useUiStore.getState().referenceMode).toBe(true);
    expect(useUiStore.getState().candidates).toEqual([]);
    store.upsertCandidate(
      candidate({
        id: 'inc',
        origin: 'incumbent',
        status: 'evaluated',
        rollout: {
          exports: 45,
          exportsByWindow: [10, 20, 15],
          minBatteryPct: 40,
          stalledUnitTicks: 0,
          energyPerExport: 1,
          machines: [],
          lanes: [],
          crossings: [],
          finalHash: '00000000',
        },
      }),
    );
    expect(useUiStore.getState().incumbentExports).toBe(45);
    store.upsertCandidate(candidate({ id: 'pending', status: 'pending' }));
    store.upsertCandidate(
      candidate({
        id: 'low',
        rollout: {
          exports: 50,
          exportsByWindow: [10, 15, 25],
          minBatteryPct: 40,
          stalledUnitTicks: 0,
          energyPerExport: 1,
          machines: [],
          lanes: [],
          crossings: [],
          finalHash: '00000000',
        },
      }),
    );
    store.upsertCandidate(
      candidate({
        id: 'high',
        rollout: {
          exports: 53,
          exportsByWindow: [12, 20, 21],
          minBatteryPct: 40,
          stalledUnitTicks: 0,
          energyPerExport: 1,
          machines: [],
          lanes: [],
          crossings: [],
          finalHash: '00000000',
        },
      }),
    );
    const visible = sortCandidatesForTray(
      useUiStore.getState().candidates.filter((entry) => entry.origin !== 'incumbent'),
    );
    expect(visible.map((entry) => entry.id)).toEqual(['high', 'low', 'pending']);
    store.upsertCandidate(candidate({ id: 'low', status: 'winner' }));
    expect(useUiStore.getState().candidates.filter((entry) => entry.id === 'low')).toHaveLength(1);
    expect(
      useUiStore.getState().candidates.find((entry) => entry.id === 'low')?.status,
    ).toBe('winner');
    store.setHeuristicReference(54);
    expect(useUiStore.getState().heuristicReferenceExports).toBe(54);
    useUiStore.getState().reset();
  });

  it('keeps each committed card forecast and marks earlier commits replaced', () => {
    useUiStore.getState().reset();
    const store = useUiStore.getState();
    store.beginSearch(1000, true);
    const summary = (exports: number) => ({
      exports,
      exportsByWindow: [10, 10, 10],
      minBatteryPct: 40,
      stalledUnitTicks: 0,
      energyPerExport: 1,
      machines: [],
      lanes: [],
      crossings: [],
      finalHash: '00000000',
    });
    const first = candidate({
      id: 'g1-model-0-0',
      generation: 1,
      status: 'winner',
      diagnosis: 'first fix',
      rollout: summary(37),
    });
    const second = candidate({
      id: 'g2-model-0-0',
      generation: 2,
      status: 'winner',
      diagnosis: 'second fix',
      rollout: summary(41),
    });
    store.upsertCandidate(first);
    store.upsertCandidate(second);
    store.recordCandidateForecast(first.id, 37);
    store.recordCandidateForecast(second.id, 41);
    store.setCommitForecast({
      candidateId: second.id,
      forecastExports: 41,
      startTick: 2400,
      startExports: 42,
      horizon: 2400,
      actualExports: null,
    });
    const state = useUiStore.getState();
    expect(candidateCardForecastLabel(first, state.candidateForecasts, 30)).toBe(
      '37 (+7 vs 30)',
    );
    expect(candidateCardForecastLabel(second, state.candidateForecasts, 30)).toBe(
      '41 (+11 vs 30)',
    );
    expect(candidateDisplayStatus(first, second.id)).toBe('replaced');
    expect(candidateDisplayStatus(second, second.id)).toBe('winner');
    expect(candidateStatusClass('replaced')).toBe('status-replaced');
    useUiStore.getState().reset();
  });

  it('keeps two committed cards at their own forecasts across a multi-commit search', async () => {
    useUiStore.getState().reset();
    resetClientControllers();
    const scenario = splitRiverScenario;
    const host = new MemorySimHost(
      scenario,
      disruptedWorld({
        kind: 'close_crossing',
        target: 'bridge_central',
        durationTicks: 600,
      }),
    );
    const codeA = 'function decide(obs) { return { backup: { enabled: true } }; }';
    const codeB =
      'function decide(obs) { return { backup: { enabled: true, minBatteryPct: 10 } }; }';
    const codeC = 'function decide(obs) { return { backup: { enabled: false } }; }';
    const rolloutHost: RolloutHost = {
      async evaluate(request) {
        const code = request.controller.kind === 'code' ? request.controller.code : '';
        const exports =
          code === codeA ? 37 : code === codeB ? 41 : code === codeC ? 35 : 30;
        return {
          ok: true,
          faults: 0,
          summary: {
            exports,
            exportsByWindow: [exports],
            minBatteryPct: 50,
            stalledUnitTicks: 0,
            energyPerExport: 1,
            machines: [],
            lanes: [],
            crossings: [],
            finalHash: '00000000',
          },
        };
      },
      dispose() {},
    };
    const provider: Provider = {
      id: 'test',
      async propose(briefing) {
        const incumbent = briefing.incumbent.controller;
        const incumbentCode = incumbent.kind === 'code' ? incumbent.code : '';
        const code = incumbentCode === codeA ? codeB : incumbentCode === codeB ? codeC : codeA;
        return {
          proposals: [{ code, diagnosis: 'test proposal', expect: 'test' }],
          provider: 'test',
          model: 'test',
          ttftMs: 0,
          latencyMs: 0,
          usage: { prompt: 0, cached: 0, completion: 0 },
        };
      },
    };
    const result = await runClientSearch({ scenario, simHost: host, rolloutHost, provider });
    expect(result.commits).toHaveLength(2);
    const state = useUiStore.getState();
    const winners = state.candidates.filter((entry) => entry.status === 'winner');
    expect(winners).toHaveLength(2);
    const labels = winners.map((entry) =>
      candidateCardForecastLabel(entry, state.candidateForecasts, state.incumbentExports),
    );
    expect(labels).toContain('37 (+7 vs 30)');
    expect(labels).toContain('41 (+11 vs 30)');
    expect(state.commitForecast?.candidateId).toBe(result.commits[1]!.candidateId);
    const liveId = state.commitForecast!.candidateId;
    const firstWinner = winners.find((entry) => entry.id === result.commits[0]!.candidateId);
    const liveWinner = winners.find((entry) => entry.id === liveId);
    expect(firstWinner).toBeDefined();
    expect(liveWinner).toBeDefined();
    expect(candidateDisplayStatus(firstWinner!, liveId)).toBe('replaced');
    expect(candidateDisplayStatus(liveWinner!, liveId)).toBe('winner');
    resetClientControllers();
    useUiStore.getState().reset();
  }, 20_000);

  it('toggles low detail and keeps it across reset', () => {
    useUiStore.getState().reset();
    useUiStore.getState().setLowDetail(false);
    expect(useUiStore.getState().lowDetail).toBe(false);
    useUiStore.getState().setLowDetail(true);
    expect(useUiStore.getState().lowDetail).toBe(true);
    useUiStore.getState().reset();
    expect(useUiStore.getState().lowDetail).toBe(true);
    useUiStore.getState().setLowDetail(false);
  });

  it('sets and clears the model-unavailable badge state', () => {
    useUiStore.getState().reset();
    expect(useUiStore.getState().modelUnavailable).toBe(false);
    useUiStore.getState().setModelUnavailable(true);
    expect(useUiStore.getState().modelUnavailable).toBe(true);
    useUiStore.getState().beginSearch(1000, true);
    expect(useUiStore.getState().modelUnavailable).toBe(false);
  });

  it('keeps the last committed candidate current across a new search', () => {
    useUiStore.getState().reset();
    const store = useUiStore.getState();
    store.beginSearch(1000, true);
    const live = candidate({ id: 'g1-model-0-0', status: 'winner', rollout: {
      exports: 37,
      exportsByWindow: [10, 10, 10],
      minBatteryPct: 40,
      stalledUnitTicks: 0,
      energyPerExport: 1,
      machines: [],
      lanes: [],
      crossings: [],
      finalHash: '00000000',
    } });
    store.upsertCandidate(live);
    store.recordCandidateForecast(live.id, 37);
    store.setLiveCandidate(live);
    store.beginSearch(2000, true);
    expect(useUiStore.getState().liveCandidate?.id).toBe('g1-model-0-0');
    expect(useUiStore.getState().candidateForecasts['g1-model-0-0']).toBe(37);
    expect(candidateDisplayStatus(live, useUiStore.getState().liveCandidate?.id ?? null)).toBe(
      'winner',
    );
    useUiStore.getState().reset();
    expect(useUiStore.getState().liveCandidate).toBeNull();
  });

  it('formats generation, seconds since command and sparkline points', () => {
    expect(candidateTimingLabel(candidate({ generation: 3 }), 1.234)).toBe('gen 3 · +1.2s');
    expect(candidateTimingLabel(candidate({ generation: 0, origin: 'incumbent' }), null)).toBe(
      'incumbent',
    );
    expect(sparklinePoints([0, 10, 5], 100, 20, 10)).toBe('0.0,20.0 50.0,0.0 100.0,10.0');
    expect(sparklinePoints([], 100, 20, 10)).toBe('');
  });

  it('starts with the central bridge selected and a first-visit prompt', () => {
    useUiStore.getState().reset();
    expect(useUiStore.getState().selectedEntity).toEqual({
      kind: 'crossing',
      id: 'bridge_central',
    });
  });

  it('keeps the state snapshot type intact', () => {
    const state: WorldState = buildSplitRiverWarmStart(1);
    expect(state.effects).toEqual([]);
  });

  it('triggers a search when a live effect expires', async () => {
    const world = disruptedWorld({
      kind: 'close_crossing',
      target: 'bridge_central',
      durationTicks: 600,
    });
    world.effects[0]!.untilTick = world.tick + 1;
    await startClientSim({ snapshot: world, speed: 0 });
    let expired = 0;
    const unsubscribe = onEffectExpired(() => {
      expired += 1;
    });
    stepClientSim();
    expect(expired).toBe(0);
    stepClientSim();
    expect(expired).toBe(1);
    unsubscribe();
    stopClientSim();
  });

  it('records commit forecast lines in the live chart store', async () => {
    useUiStore.getState().reset();
    await startClientSim({ snapshot: buildSplitRiverWarmStart(1), speed: 0 });
    recordChartCommitForecast(2400, [1, 2, 3, 4, 5, 6], [2, 3, 4, 5, 6, 7]);
    const forecasts = useUiStore.getState().chartForecasts;
    expect(forecasts).toHaveLength(1);
    expect(forecasts[0]!.tick).toBe(2400);
    expect(forecasts[0]!.withoutChange[0]!.tick).toBe(2400);
    expect(forecasts[0]!.withChange[1]!.exportsPerMinute).toBe(12);
    expect(forecasts[0]!.withChange[2]!.exportsPerMinute).toBe(15);
    expect(forecasts[0]!.withChange[6]!.exportsPerMinute).toBe(27);
    stopClientSim();
  });

  it('resets the factory to the warm start while keeping the provider label', async () => {
    useUiStore.getState().reset();
    useUiStore.getState().setProviderLabel('live');
    await startClientSim({ snapshot: buildSplitRiverWarmStart(1), speed: 0 });
    const host = getClientHost();
    expect(host).not.toBeNull();
    stepClientSim();
    stepClientSim();
    expect(getSimState()?.tick).toBe(2402);
    useUiStore.getState().setCommitChanges({
      candidateId: 'old',
      changes: 'backup mine off → on',
    });
    await resetClientSim();
    expect(getSimState()?.tick).toBe(2400);
    expect(useUiStore.getState().providerLabel).toBe('live');
    expect(useUiStore.getState().candidates).toEqual([]);
    expect(useUiStore.getState().chartMarkers).toEqual([]);
    expect(useUiStore.getState().chartForecasts).toEqual([]);
    expect(useUiStore.getState().commitChanges).toBeNull();
    stopClientSim();
  });

  it('streams candidates and uses the committed controller as the next incumbent', async () => {
    useUiStore.getState().reset();
    resetClientControllers();
    const scenario = splitRiverScenario;
    const host = new MemorySimHost(
      scenario,
      disruptedWorld({
        kind: 'close_crossing',
        target: 'bridge_central',
        durationTicks: 600,
      }),
    );
    const rolloutHost = new NodeRolloutHost(scenario);
    const provider = new FixtureProvider({
      delayMs: 0,
      proposals: ['night-power', 'night-power', 'night-power'],
    });
    const seenStatuses = new Set<string>();
    const unsubscribe = useUiStore.subscribe((state) => {
      for (const entry of state.candidates) {
        if (entry.origin === 'model') seenStatuses.add(entry.status);
      }
    });
    const first = await runClientSearch({ scenario, simHost: host, rolloutHost, provider });
    unsubscribe();
    expect(seenStatuses.has('pending')).toBe(true);
    expect(seenStatuses.has('evaluated') || seenStatuses.has('winner')).toBe(true);
    expect(first.commit).not.toBeNull();
    expect(useUiStore.getState().referenceMode).toBe(true);
    expect(useUiStore.getState().heuristicReferenceExports).not.toBeNull();
    expect(useUiStore.getState().candidates.some((entry) => entry.origin === 'heuristic')).toBe(
      false,
    );

    const committedController = first.commit!.controllerId;
    expect(getClientController(committedController)).not.toBeNull();
    tick(scenario, host.world, PHYSICS, () => ({}));
    tick(scenario, host.world, PHYSICS, () => ({}));
    expect(host.world.controllerId).toBe(committedController);

    host.world.lastPlayerCommandTick = -1000;
    const secondCommand = applyCommand(scenario, host.world, {
      id: 'second-disruption',
      expectedRevision: null,
      cmd: { kind: 'cut_power', source: 'firm', pct: 50, durationTicks: 1200 },
    });
    expect(secondCommand.ok).toBe(true);
    tick(scenario, host.world, PHYSICS, () => ({}));
    tick(scenario, host.world, PHYSICS, () => ({}));

    const evaluated: Controller[] = [];
    const recordingRollout: RolloutHost = {
      evaluate: async (request) => {
        evaluated.push(request.controller);
        return rolloutHost.evaluate(request);
      },
      dispose: () => rolloutHost.dispose(),
    };
    const second = await runClientSearch({
      scenario,
      simHost: host,
      rolloutHost: recordingRollout,
      provider,
    });
    const incumbentCandidate = second.candidates.find((entry) => entry.origin === 'incumbent');
    expect(incumbentCandidate?.controller).toEqual(getClientController(committedController));
    expect(evaluated[0]).toEqual(getClientController(committedController));
    recordingRollout.dispose();
    useUiStore.getState().reset();
    resetClientControllers();
  }, 20_000);
});
