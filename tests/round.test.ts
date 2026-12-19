import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LocalRolloutHost } from '../src/hosts';
import { splitRiverScenario } from '../src/scenarios/split-river';
import {
  ROUND_INTERVENTIONS,
  ROUND_TICKS,
  actualByWindowFromCheckpoints,
  formatRoundHeadline,
  liveRoundResilience,
  roundInterventionsLeft,
  roundSecondsLeft,
  roundCardModel,
  runRoundReference,
  summarizeRoundFromLog,
} from '../src/web/round';
import type { RunLogRecord } from '../src/web/replay-core';
import { setClientSpeed } from '../src/web/sim-client';
import { useUiStore } from '../src/web/store';

const fixtureLog = readFileSync(
  new URL('./fixtures/round-log.jsonl', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as RunLogRecord);

describe('chaos round helpers (WP9 steps 2–5)', () => {
  it('computes the same 1,800-tick reference for the same seed', async () => {
    const host = new LocalRolloutHost(splitRiverScenario);
    const first = await runRoundReference(host, splitRiverScenario, 1);
    const second = await runRoundReference(host, splitRiverScenario, 1);
    expect(first).toEqual(second);
    expect(first).toHaveLength(ROUND_TICKS / 100);
    expect(first.every((value) => value >= 0)).toBe(true);
    host.dispose();
  });

  it('extracts 100-tick actual windows from checkpoints', () => {
    expect(actualByWindowFromCheckpoints(fixtureLog, 2400, 4200)).toEqual([
      2, 4, 4, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
    ]);
    expect(actualByWindowFromCheckpoints(fixtureLog, 2400, 2600)).toEqual([2, 4]);
    expect(actualByWindowFromCheckpoints(fixtureLog, 2400, 2400)).toEqual([]);
  });

  it('recomputes the end-card numbers from the recorded fixture log', () => {
    const summary = summarizeRoundFromLog(fixtureLog);
    expect(summary).toEqual({
      percent: 95.8,
      worstStretchPercent: 87.5,
      commits: 2,
      medianTimeToFixSeconds: 3.3,
      interventions: [
        'Close Central bridge · 60 s',
        'Cut firm power 50% · 2 min',
        'Add 2 haulers',
      ],
    });
    expect(formatRoundHeadline(summary!)).toBe('The factory held 95.8% of normal output.');
    expect(roundCardModel(summary!)).toEqual({
      headline: 'The factory held 95.8% of normal output.',
      percent: '95.8%',
      worstStretch: '87.5%',
      commits: '2',
      medianTimeToFix: '3.3s',
      interventions: [
        'Close Central bridge · 60 s',
        'Cut firm power 50% · 2 min',
        'Add 2 haulers',
      ],
    });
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
      commits: 1,
      medianTimeToFixSeconds: 1.5,
      interventions: [],
    });
    setClientSpeed(0);
    expect(useUiStore.getState().speed).toBe(0);
    useUiStore.getState().reset();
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
      tick: 2410,
      label: 'Add 2 haulers',
      command: { kind: 'add_units', count: 2 },
    });
    expect(useUiStore.getState().roundInterventions).toHaveLength(1);
    useUiStore.getState().finishRound({
      percent: 90,
      worstStretchPercent: 80,
      commits: 1,
      medianTimeToFixSeconds: 1.5,
      interventions: ['Add 2 haulers'],
    });
    expect(useUiStore.getState().roundStatus).toBe('ended');
    expect(useUiStore.getState().roundSummary?.percent).toBe(90);
    useUiStore.getState().reset();
    expect(useUiStore.getState().roundStatus).toBe('idle');
    expect(useUiStore.getState().roundSummary).toBeNull();
  });

  it('computes live resilience from completed checkpoints and round HUD helpers', () => {
    const liveStart = liveRoundResilience(fixtureLog, 2400, Array.from({ length: 18 }, () => 4), 2400);
    expect(liveStart.percent).toBe(100);
    const liveFirst = liveRoundResilience(fixtureLog, 2400, Array.from({ length: 18 }, () => 4), 2500);
    expect(liveFirst.percent).toBe(50);
    expect(roundSecondsLeft(2400, 4200)).toBe(180);
    expect(roundSecondsLeft(4195, 4200)).toBe(1);
    expect(roundSecondsLeft(4200, 4200)).toBe(0);
    expect(roundInterventionsLeft(0)).toBe(ROUND_INTERVENTIONS);
    expect(roundInterventionsLeft(2)).toBe(1);
    expect(roundInterventionsLeft(3)).toBe(0);
    expect(roundInterventionsLeft(5)).toBe(0);
  });
});
