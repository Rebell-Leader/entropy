import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type {
  Candidate,
  Controller,
  Envelope,
  Provider,
  RolloutHost,
  Scenario,
  SimHost,
  WorldState,
} from '../src/contracts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, fork, tick } from '../src/sim';
import { resetClientControllers } from '../src/web/controller-registry';
import { getRunLogRecords } from '../src/web/run-log';
import { runClientSearch } from '../src/web/search-client';
import { rewriteDeploymentSentence } from '../src/web/rewrite-copy';
import { buildRoundChartSeries, roundChartValues } from '../src/web/round-chart';
import { summarizeRoundFromLog } from '../src/web/round';
import { useUiStore } from '../src/web/store';
import type { RunLogRecord } from '../src/web/replay-core';

const styles = readFileSync(new URL('../src/web/styles.css', import.meta.url), 'utf8');
const traySource = readFileSync(new URL('../src/web/CandidateTray.tsx', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../src/web/App.tsx', import.meta.url), 'utf8');

const PHYSICS = { aetherite: null };
const reference = [4, 2, 2, 2, 4, 2, 1, 3, 2, 2, 3, 2, 2, 2, 2, 3, 3, 2];
const actual = [4, 2, 2, 3, 2, 1, 2, 0, 1, 2, 1, 2, 0, 1, 1, 1, 0, 1];
const fixtureLog = readFileSync(
  new URL('./fixtures/round-log.jsonl', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as RunLogRecord);

class MemorySimHost implements SimHost {
  readonly controllers = new Map<string, Controller>();
  private listeners: ((state: WorldState) => void)[] = [];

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

function summary(exports: number) {
  return {
    exports,
    exportsByWindow: [exports],
    minBatteryPct: 50,
    stalledUnitTicks: 0,
    energyPerExport: 1,
    machines: [],
    lanes: [],
    crossings: [],
    finalHash: '00000000',
  };
}

describe('W1 search trigger timing', () => {
  it('formats player, reopening and Search now rewrite sentences', () => {
    expect(
      rewriteDeploymentSentence({
        number: 1,
        secondsAfterMove: 4.3,
        triggerKind: 'player',
        phrases: ['switched the backup mine on'],
      }),
    ).toBe('Rewrite 1 deployed 4.3 s after your move: switched the backup mine on');
    expect(
      rewriteDeploymentSentence({
        number: 3,
        secondsAfterMove: 2.0,
        triggerKind: 'reopening',
        crossingName: 'South bridge',
        phrases: ['more trucks on Smelter → Parts mill'],
      }),
    ).toBe(
      'Rewrite 3 deployed 2.0 s after the South bridge reopened: more trucks on Smelter → Parts mill',
    );
    expect(
      rewriteDeploymentSentence({
        number: 2,
        secondsAfterMove: 1.5,
        triggerKind: 'search_now',
        phrases: ['trucks take the shortest route'],
      }),
    ).toBe('Rewrite 2 deployed 1.5 s after Search now: trucks take the shortest route');
  });

  it('keeps HUD time to fix and first rewrite on player disruptions only in a disruption + reopening log', async () => {
    useUiStore.getState().reset();
    resetClientControllers();
    const scenario = splitRiverScenario;
    const host = new MemorySimHost(scenario, fork(buildSplitRiverWarmStart(1)));
    const codeA = 'function decide(obs) { return { backup: { enabled: true } }; }';
    const codeB = 'function decide(obs) { return { backup: { enabled: true, minBatteryPct: 10 } }; }';
    let phase: 1 | 2 = 1;
    const rolloutHost: RolloutHost = {
      async evaluate(request) {
        const code = request.controller.kind === 'code' ? request.controller.code : '';
        const exports = code === codeA ? 37 : code === codeB ? 41 : 30;
        return { ok: true, faults: 0, summary: summary(exports) };
      },
      dispose() {},
    };
    const provider: Provider = {
      id: 'test',
      async propose() {
        const code = phase === 1 ? codeA : codeB;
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
    useUiStore.getState().activateRound({
      startTick: 2400,
      endTick: 4200,
      referenceByWindow: reference,
      startedAt: performance.now() - 10_000,
    });
    const now = performance.now();
    useUiStore.getState().markCommandAccepted(now - 4300);
    useUiStore.getState().recordRoundIntervention({
      id: 'int-1',
      tick: 2410,
      effectiveTick: 2411,
      label: 'Close Central bridge · 3 min',
      command: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 1800 },
      startedAt: now - 4300,
    });
    useUiStore.getState().setRoundSearchInterventionId('int-1');
    const first = await runClientSearch({
      scenario,
      simHost: host,
      rolloutHost,
      provider,
      trigger: { kind: 'player', at: now - 4300 },
    });
    expect(first.commits.length).toBeGreaterThanOrEqual(1);
    useUiStore.getState().applyRewriteChange(['switched the backup mine on'], 2420);
    const firstFix = useUiStore.getState().timeToFixSeconds;
    expect(firstFix).not.toBeNull();
    expect(useUiStore.getState().rewrites[0]!.triggerKind).toBe('player');
    expect(rewriteDeploymentSentence(useUiStore.getState().rewrites[0]!)).toContain(
      'after your move: switched the backup mine on',
    );

    tick(scenario, host.world, PHYSICS, () => ({}));
    tick(scenario, host.world, PHYSICS, () => ({}));
    phase = 2;
    useUiStore.getState().setRoundSearchInterventionId(null);
    const second = await runClientSearch({
      scenario,
      simHost: host,
      rolloutHost,
      provider,
      trigger: { kind: 'reopening', at: performance.now() - 2000, crossingId: 'bridge_south' },
    });
    expect(second.commits.length).toBeGreaterThanOrEqual(1);
    useUiStore.getState().applyRewriteChange(['trucks take the least crowded route'], 2600);
    expect(useUiStore.getState().timeToFixSeconds).toBe(firstFix);
    const secondRewrite = useUiStore.getState().rewrites[1]!;
    expect(secondRewrite.triggerKind).toBe('reopening');
    expect(secondRewrite.crossingName).toBe('South bridge');
    expect(rewriteDeploymentSentence(secondRewrite)).toContain(
      'after the South bridge reopened: trucks take the least crowded route',
    );
    const triggers = getRunLogRecords().filter((record) => record.type === 'search.trigger');
    expect(triggers.map((record) => record.kind)).toEqual(['player', 'reopening']);
    const commits = getRunLogRecords().filter((record) => record.type === 'controller.commit');
    expect(commits[0]!.triggerKind).toBe('player');
    expect(commits[0]!.interventionId).toBe('int-1');
    expect(commits[commits.length - 1]!.triggerKind).toBe('reopening');
    expect(commits[commits.length - 1]!.interventionId).toBeUndefined();

    const log: RunLogRecord[] = [
      {
        type: 'round.start',
        tick: 2400,
        endTick: 4200,
        seed: 1,
        referenceByWindow: reference,
        interventionsAllowed: 3,
      },
      {
        type: 'round.intervention',
        id: 'int-1',
        tick: 2410,
        effectiveTick: 2411,
        label: 'Close Central bridge · 3 min',
        command: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 1800 },
      },
      {
        type: 'controller.commit',
        tick: 2420,
        candidateId: 'g1-model-0-0',
        controllerId: 'c1',
        forecastExports: 54,
        timeToFirstFixSeconds: 4.3,
        interventionId: 'int-1',
        origin: 'model',
        triggerKind: 'player',
      },
      {
        type: 'search.trigger',
        kind: 'reopening',
        at: 5000,
        tick: 2785,
        crossingId: 'bridge_south',
        crossingName: 'South bridge',
      },
      {
        type: 'controller.commit',
        tick: 2900,
        candidateId: 'g2-model-0-0',
        controllerId: 'c2',
        forecastExports: 55,
        origin: 'model',
        triggerKind: 'reopening',
        triggerSeconds: 2,
      },
      {
        type: 'round.end',
        tick: 4200,
        normalShipments: 43,
        unchangedShipments: 25,
        actualShipments: 31,
        commitsByOrigin: { model: 2, mutation: 0 },
      },
    ];
    expect(summarizeRoundFromLog(log)?.firstRewriteSeconds).toBe(4.3);
    useUiStore.getState().reset();
    resetClientControllers();
  }, 20_000);
});

describe('W2/W3/W4 layout and shared selector', () => {
  it('keeps tray change phrases on one ellipsis line and drops the model note from tray cards', () => {
    expect(traySource).not.toContain("model's note");
    expect(styles).toMatch(/\.candidate-changes\s*\{[^}]*white-space:\s*nowrap/);
    expect(styles).toMatch(/\.candidate-changes\s*\{[^}]*text-overflow:\s*ellipsis/);
    expect(styles).toMatch(/\.candidate-sparkline\s*\{[^}]*flex:\s*0 0 auto/);
  });

  it('uses the chart values for the HUD at three ticks', () => {
    const cases: { tick: number; liveExports: number | null }[] = [
      { tick: 2500, liveExports: null },
      { tick: 2550, liveExports: 49 },
      { tick: 4200, liveExports: null },
    ];
    for (const { tick, liveExports } of cases) {
      const series = buildRoundChartSeries(
        fixtureLog,
        2400,
        4200,
        reference,
        actual,
        tick,
        liveExports,
      );
      const hud = roundChartValues(
        fixtureLog,
        2400,
        4200,
        reference,
        actual,
        tick,
        liveExports,
      );
      expect(hud, `tick ${tick}`).toEqual(series.current);
    }
    expect(
      roundChartValues(fixtureLog, 2400, 4200, reference, actual, 2550, 49),
    ).toEqual({ normal: 4, unchanged: 4, actual: 7 });
    expect(
      roundChartValues(fixtureLog, 2400, 4200, reference, actual, 4200, null),
    ).toEqual({ normal: 43, unchanged: 26, actual: 26 });
  });

  it('puts the scrollable Rewrites list directly under the side-panel heading', () => {
    const headingIndex = appSource.indexOf('<div className="first-visit');
    const rewritesIndex = appSource.indexOf('<div className="rewrites-list">');
    const selectedIndex = appSource.indexOf('Selected {selectedEntity.kind}');
    expect(headingIndex).toBeGreaterThanOrEqual(0);
    expect(rewritesIndex).toBeGreaterThan(headingIndex);
    expect(rewritesIndex).toBeLessThan(selectedIndex);
    expect(styles).toMatch(/\.rewrites-scroll\s*\{[^}]*max-height:\s*116px/);
    expect(styles).toMatch(/\.rewrites-scroll\s*\{[^}]*overflow-y:\s*auto/);
  });
});
