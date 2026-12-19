import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RolloutCommand } from '../src/contracts';
import { LocalRolloutHost, LocalSimHost, NodeRolloutHost } from '../src/hosts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { resilience } from '../src/search';
import {
  ROUND_INTERVENTIONS,
  ROUND_TICKS,
  actualByWindowFromCheckpoints,
  formatRoundHeadline,
  liveRoundResilience,
  roundCardModel,
  roundInterventionsLeft,
  roundSecondsLeft,
  runRoundCounterfactual,
  runRoundReference,
  summarizeRoundFromLog,
} from '../src/web/round';
import { defaultPolicyController } from '../src/web/controller-registry';
import { setClientSpeed } from '../src/web/sim-client';
import { useUiStore } from '../src/web/store';
import type { RunLogRecord } from '../src/web/replay-core';

const reference = [4, 2, 2, 2, 4, 2, 1, 3, 2, 2, 3, 2, 2, 2, 2, 3, 3, 2];
const actual = [4, 2, 2, 3, 2, 1, 2, 0, 1, 2, 1, 2, 0, 1, 1, 1, 0, 1];
const closeCentral3Min: RolloutCommand[] = [
  {
    tick: 2630,
    cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 1800 },
  },
];

const fixtureLog = readFileSync(
  new URL('./fixtures/round-log.jsonl', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as RunLogRecord);

describe('chaos round helpers (WP9 steps 2–5, T1–T3)', () => {
  it('computes the same 1,800-tick reference for the same seed', async () => {
    const host = new LocalRolloutHost(splitRiverScenario);
    const first = await runRoundReference(host, splitRiverScenario, 1);
    const second = await runRoundReference(host, splitRiverScenario, 1);
    expect(first).toEqual(second);
    expect(first).toEqual(reference);
    expect(first.reduce((a, b) => a + b, 0)).toBe(43);
    expect(first).toHaveLength(ROUND_TICKS / 100);
    host.dispose();
  });

  it('extracts 100-tick actual windows from checkpoints', () => {
    expect(actualByWindowFromCheckpoints(fixtureLog, 2400, 4200)).toEqual(actual);
    expect(actualByWindowFromCheckpoints(fixtureLog, 2400, 2600)).toEqual([4, 2]);
    expect(actualByWindowFromCheckpoints(fixtureLog, 2400, 2400)).toEqual([]);
  });

  it('recomputes the end-card numbers from the recorded fixture log', () => {
    const summary = summarizeRoundFromLog(fixtureLog);
    expect(summary).toEqual({
      percent: 60.5,
      worstStretchPercent: 28.6,
      withoutRewritesPercent: 60.5,
      withoutRewritesWorstStretchPercent: 28.6,
      commits: 3,
      fixedInterventions: 2,
      interventionCount: 3,
      medianTimeToFirstFixSeconds: 3.3,
      interventions: [
        'Close Central bridge · 60 s',
        'Cut firm power 50% · 2 min',
        'Add 2 haulers',
      ],
    });
    expect(formatRoundHeadline(summary!)).toBe('The factory held 60.5% of normal output.');
    expect(roundCardModel(summary!)).toEqual({
      headline: 'The factory held 60.5% of normal output.',
      withoutRewritesHeadline: 'Without the controller rewrites: 60.5%.',
      percent: '60.5%',
      worstStretch: '28.6%',
      withoutRewrites: '60.5%',
      withoutRewritesWorstStretch: '28.6%',
      commits: '3',
      medianTimeToFirstFix: '3.3s',
      fixedLabel: 'fixed 2 of 3',
      interventions: [
        'Close Central bridge · 60 s',
        'Cut firm power 50% · 2 min',
        'Add 2 haulers',
      ],
    });
  });

  it('computes live resilience from completed checkpoints and round HUD helpers', () => {
    const liveStart = liveRoundResilience(fixtureLog, 2400, reference, 2400);
    expect(liveStart.percent).toBe(100);
    const liveFirst = liveRoundResilience(fixtureLog, 2400, reference, 2500);
    expect(liveFirst.percent).toBe(100);
    const liveEnd = liveRoundResilience(fixtureLog, 2400, reference, 4200);
    expect(liveEnd.percent).toBe(60.5);
    expect(liveEnd.worstStretchPercent).toBe(28.6);
    expect(roundSecondsLeft(2400, 4200)).toBe(180);
    expect(roundSecondsLeft(4195, 4200)).toBe(1);
    expect(roundSecondsLeft(4200, 4200)).toBe(0);
    expect(roundInterventionsLeft(0)).toBe(ROUND_INTERVENTIONS);
    expect(roundInterventionsLeft(2)).toBe(1);
    expect(roundInterventionsLeft(3)).toBe(0);
    expect(roundInterventionsLeft(5)).toBe(0);
  });

  it('counterfactual with no interventions equals the reference at 100%', async () => {
    const host = new LocalRolloutHost(splitRiverScenario);
    const referenceRun = await runRoundReference(host, splitRiverScenario, 1);
    const counterfactual = await runRoundCounterfactual(host, splitRiverScenario, [], 1);
    expect(counterfactual).toEqual(referenceRun);
    const score = resilience(counterfactual, referenceRun);
    expect(score.percent).toBe(100);
    expect(score.worstStretchPercent).toBe(100);
    host.dispose();
  });

  it('counterfactual for central closed 3 min at tick 2630 matches the recorded measurement', async () => {
    const host = new LocalRolloutHost(splitRiverScenario);
    const counterfactual = await runRoundCounterfactual(
      host,
      splitRiverScenario,
      closeCentral3Min,
      1,
    );
    expect(counterfactual.reduce((a, b) => a + b, 0)).toBe(26);
    const score = resilience(counterfactual, reference);
    expect(score.percent).toBe(60.5);
    expect(score.worstStretchPercent).toBe(28.6);
    host.dispose();
  });

  it('runs the counterfactual through the worker rollout host too', async () => {
    const host = new NodeRolloutHost(splitRiverScenario);
    const counterfactual = await runRoundCounterfactual(
      host,
      splitRiverScenario,
      closeCentral3Min,
      1,
    );
    expect(counterfactual.reduce((a, b) => a + b, 0)).toBe(26);
    host.dispose();
  }, 20_000);

  it('counterfactual equals a live LocalSimHost run with search disabled, window by window', async () => {
    const live = new LocalSimHost();
    await live.start({
      scenarioId: 'split-river',
      seed: 1,
      snapshot: buildSplitRiverWarmStart(1),
    });
    await live.register('default', defaultPolicyController(splitRiverScenario));
    live.setSpeed(0);
    const windows: number[] = [];
    let previousExports = (await live.snapshot()).exports;
    for (let i = 0; i < ROUND_TICKS; i++) {
      const tick = 2400 + i;
      for (let c = 0; c < closeCentral3Min.length; c++) {
        const command = closeCentral3Min[c]!;
        if (tick === command.tick - 1) {
          const result = await live.command({
            id: `live-counterfactual-${c}`,
            expectedRevision: null,
            cmd: command.cmd,
          });
          expect(result.ok).toBe(true);
        }
      }
      live.step();
      if ((i + 1) % 100 === 0) {
        const state = await live.snapshot();
        windows.push(state.exports - previousExports);
        previousExports = state.exports;
      }
    }
    live.dispose();
    const host = new LocalRolloutHost(splitRiverScenario);
    const counterfactual = await runRoundCounterfactual(
      host,
      splitRiverScenario,
      closeCentral3Min,
      1,
    );
    host.dispose();
    expect(windows).toEqual(counterfactual);
  });

  it('tracks round preparation, activation, interventions, end summary and reset', () => {
    useUiStore.getState().reset();
    useUiStore.getState().beginRound();
    expect(useUiStore.getState().roundStatus).toBe('preparing');
    useUiStore.getState().activateRound({
      startTick: 2400,
      endTick: 4200,
      referenceByWindow: [4, 4],
      startedAt: 1234,
    });
    expect(useUiStore.getState().roundStatus).toBe('active');
    expect(useUiStore.getState().roundEndTick).toBe(4200);
    useUiStore.getState().recordRoundIntervention({
      id: 'int-1',
      tick: 2410,
      effectiveTick: 2411,
      label: 'Add 2 haulers',
      command: { kind: 'add_units', count: 2 },
      startedAt: 2000,
    });
    expect(useUiStore.getState().roundInterventions).toHaveLength(1);
    useUiStore.getState().finishRound({
      percent: 90,
      worstStretchPercent: 80,
      withoutRewritesPercent: 70,
      withoutRewritesWorstStretchPercent: 60,
      commits: 1,
      fixedInterventions: 1,
      interventionCount: 1,
      medianTimeToFirstFixSeconds: 1.5,
      interventions: ['Add 2 haulers'],
    });
    expect(useUiStore.getState().roundStatus).toBe('ended');
    expect(useUiStore.getState().roundSummary?.percent).toBe(90);
    useUiStore.getState().reset();
    expect(useUiStore.getState().roundStatus).toBe('idle');
    expect(useUiStore.getState().roundSummary).toBeNull();
  });

  it('locks speed to 1x while a round is active and releases it after the end', () => {
    useUiStore.getState().reset();
    useUiStore.getState().activateRound({
      startTick: 2400,
      endTick: 4200,
      referenceByWindow: [4, 4],
      startedAt: 1234,
    });
    setClientSpeed(4);
    expect(useUiStore.getState().speed).toBe(1);
    setClientSpeed(0);
    expect(useUiStore.getState().speed).toBe(1);
    useUiStore.getState().finishRound({
      percent: 90,
      worstStretchPercent: 80,
      withoutRewritesPercent: 70,
      withoutRewritesWorstStretchPercent: 60,
      commits: 1,
      fixedInterventions: 1,
      interventionCount: 1,
      medianTimeToFirstFixSeconds: 1.5,
      interventions: [],
    });
    setClientSpeed(0);
    expect(useUiStore.getState().speed).toBe(0);
    useUiStore.getState().reset();
  });
});
