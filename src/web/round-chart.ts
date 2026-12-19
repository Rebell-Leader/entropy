import type { RunLogRecord } from './replay-core';

export const ROUND_WINDOW_TICKS = 100;

export interface RoundChartPoint {
  tick: number;
  value: number;
}

export interface RoundChartSeries {
  normal: RoundChartPoint[];
  unchanged: RoundChartPoint[];
  actual: RoundChartPoint[];
  current: { normal: number; unchanged: number; actual: number };
}

function checkpointExports(records: RunLogRecord[]): Map<number, number> {
  const byTick = new Map<number, number>();
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    if (record.type !== 'checkpoint') continue;
    if (typeof record.tick !== 'number' || typeof record.exports !== 'number') continue;
    byTick.set(record.tick, record.exports);
  }
  return byTick;
}

function valueAt(points: RoundChartPoint[], tick: number): number {
  let value = 0;
  for (let i = 0; i < points.length; i++) {
    if (points[i]!.tick > tick) break;
    value = points[i]!.value;
  }
  return value;
}

export function buildRoundChartSeries(
  records: RunLogRecord[],
  startTick: number,
  endTick: number,
  referenceByWindow: number[],
  unchangedByWindow: number[] | null,
  currentTick: number,
  liveExports: number | null = null,
): RoundChartSeries {
  const normal: RoundChartPoint[] = [{ tick: startTick, value: 0 }];
  let normalCumulative = 0;
  const windows = Math.max(0, Math.floor((endTick - startTick) / ROUND_WINDOW_TICKS));
  for (let i = 0; i < windows; i++) {
    normalCumulative += referenceByWindow[i] ?? 0;
    normal.push({ tick: startTick + (i + 1) * ROUND_WINDOW_TICKS, value: normalCumulative });
  }

  const unchanged: RoundChartPoint[] = [{ tick: startTick, value: 0 }];
  const unchangedSource = unchangedByWindow ?? referenceByWindow;
  let unchangedCumulative = 0;
  const completed = Math.max(
    0,
    Math.min(windows, Math.floor((currentTick - startTick) / ROUND_WINDOW_TICKS)),
  );
  for (let i = 0; i < completed; i++) {
    unchangedCumulative += unchangedSource[i] ?? 0;
    unchanged.push({ tick: startTick + (i + 1) * ROUND_WINDOW_TICKS, value: unchangedCumulative });
  }

  const byTick = checkpointExports(records);
  const startExports = byTick.get(startTick);
  const actual: RoundChartPoint[] = [{ tick: startTick, value: 0 }];
  if (startExports !== undefined) {
    const ticks: number[] = [];
    for (const tick of byTick.keys()) {
      if (tick > startTick && tick <= endTick && tick <= currentTick) ticks.push(tick);
    }
    ticks.sort((a, b) => a - b);
    for (let i = 0; i < ticks.length; i++) {
      const tick = ticks[i]!;
      const value = Math.max(0, (byTick.get(tick) ?? startExports) - startExports);
      actual.push({ tick, value });
    }
    const last = actual[actual.length - 1]!;
    const cappedNow = Math.min(currentTick, endTick);
    if (
      liveExports !== null &&
      cappedNow > last.tick &&
      cappedNow > startTick
    ) {
      actual.push({ tick: cappedNow, value: Math.max(0, liveExports - startExports) });
    }
  }

  return {
    normal,
    unchanged,
    actual,
    current: {
      normal: valueAt(normal, currentTick),
      unchanged: valueAt(unchanged, currentTick),
      actual: valueAt(actual, currentTick),
    },
  };
}


export function roundChartValues(
  records: RunLogRecord[],
  startTick: number,
  endTick: number,
  referenceByWindow: number[],
  unchangedByWindow: number[] | null,
  currentTick: number,
  liveExports: number | null = null,
): RoundChartSeries['current'] {
  return buildRoundChartSeries(
    records,
    startTick,
    endTick,
    referenceByWindow,
    unchangedByWindow,
    currentTick,
    liveExports,
  ).current;
}
