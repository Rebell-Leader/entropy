import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RolloutCommand } from '../src/contracts';
import { LocalRolloutHost } from '../src/hosts';
import { splitRiverScenario } from '../src/scenarios/split-river';
import { buildRoundChartSeries } from '../src/web/round-chart';
import { runRoundCounterfactual } from '../src/web/round';
import type { RunLogRecord } from '../src/web/replay-core';

const reference = [4, 2, 2, 2, 4, 2, 1, 3, 2, 2, 3, 2, 2, 2, 2, 3, 3, 2];
const actual = [4, 2, 2, 3, 2, 1, 2, 0, 1, 2, 1, 2, 0, 1, 1, 1, 0, 1];

const fixtureLog = readFileSync(
  new URL('./fixtures/round-log.jsonl', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as RunLogRecord);

describe('WP11 task 5 round cumulative chart series', () => {
  it('builds normal, unchanged and actual cumulative series from the fixture log', () => {
    const series = buildRoundChartSeries(
      fixtureLog,
      2400,
      4200,
      reference,
      actual,
      4200,
      null,
    );
    expect(series.normal.map((point) => point.tick)).toEqual([
      2400, 2500, 2600, 2700, 2800, 2900, 3000, 3100, 3200, 3300, 3400, 3500, 3600,
      3700, 3800, 3900, 4000, 4100, 4200,
    ]);
    expect(series.normal[series.normal.length - 1]!.value).toBe(43);
    expect(series.actual.map((point) => point.value)).toEqual([
      0, 4, 6, 8, 11, 13, 14, 16, 16, 17, 19, 20, 22, 22, 23, 24, 25, 25, 26,
    ]);
    expect(series.unchanged[series.unchanged.length - 1]!.value).toBe(26);
    expect(series.current).toEqual({ normal: 43, unchanged: 26, actual: 26 });
  });

  it('draws unchanged only up to the current tick and includes the live actual point', () => {
    const series = buildRoundChartSeries(
      fixtureLog,
      2400,
      4200,
      reference,
      actual,
      2550,
      49,
    );
    expect(series.normal[series.normal.length - 1]!.tick).toBe(4200);
    expect(series.unchanged[series.unchanged.length - 1]!.tick).toBe(2500);
    expect(series.actual[series.actual.length - 1]).toEqual({ tick: 2550, value: 7 });
    expect(series.current).toEqual({ normal: 4, unchanged: 4, actual: 7 });
  });

  it('changes the orange series after a second disruption only from that disruption onward', async () => {
    const host = new LocalRolloutHost(splitRiverScenario);
    const first: RolloutCommand = {
      tick: 2501,
      cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
    };
    const second: RolloutCommand = {
      tick: 3001,
      cmd: { kind: 'cut_power', source: 'firm', pct: 50, durationTicks: 1200 },
    };
    const before = await runRoundCounterfactual(host, splitRiverScenario, [first], 1);
    const after = await runRoundCounterfactual(host, splitRiverScenario, [first, second], 1);
    host.dispose();
    const seriesBefore = buildRoundChartSeries([], 2400, 4200, reference, before, 4200, null)
      .unchanged;
    const seriesAfter = buildRoundChartSeries([], 2400, 4200, reference, after, 4200, null)
      .unchanged;
    for (let i = 0; i < seriesBefore.length; i++) {
      const pointBefore = seriesBefore[i]!;
      const pointAfter = seriesAfter[i]!;
      if (pointBefore.tick <= second.tick) {
        expect(pointAfter.value, `tick ${pointBefore.tick}`).toBe(pointBefore.value);
      }
    }
    expect(seriesAfter[seriesAfter.length - 1]!.value).not.toBe(
      seriesBefore[seriesBefore.length - 1]!.value,
    );
  });
});
