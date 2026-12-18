import type { WorldState } from '../contracts';

export const CHART_WINDOW_TICKS = 3600;
export const ROLLING_WINDOW_TICKS = 600;
export const CHART_SAMPLE_INTERVAL_TICKS = 10;
export const CHART_FORECAST_TICKS = 2400;
const WINDOW_TICK = 100;
const FORECAST_WINDOW_COUNT = ROLLING_WINDOW_TICKS / WINDOW_TICK;

export interface ChartSample {
  tick: number;
  exportsPerMinute: number;
}

export type ChartMarkerKind = 'command' | 'commit';

export interface ChartMarker {
  tick: number;
  kind: ChartMarkerKind;
}

export interface ChartForecast {
  tick: number;
  withoutChange: ChartSample[];
  withChange: ChartSample[];
}

export interface ChartData {
  samples: ChartSample[];
  markers: ChartMarker[];
  forecasts: ChartForecast[];
  referenceExportsPerMinute: number;
}

export interface ChartTracker {
  recordState(state: WorldState): boolean;
  addMarker(tick: number, kind: ChartMarkerKind): boolean;
  addCommitForecast(
    tick: number,
    withoutChangeWindows: number[],
    withChangeWindows: number[],
  ): boolean;
  snapshot(): ChartData;
}

export function formatExportsPerMinute(value: number): string {
  return value.toFixed(1);
}

export function chartDomain(nowTick: number): { startTick: number; endTick: number } {
  const now = Math.max(nowTick, ROLLING_WINDOW_TICKS);
  return {
    startTick: Math.max(0, now - CHART_WINDOW_TICKS),
    endTick: now + CHART_FORECAST_TICKS,
  };
}

export function windowsToPerMinuteSamples(
  windows: number[],
  startTick: number,
): ChartSample[] {
  const samples: ChartSample[] = [];
  for (let i = 0; i < windows.length; i++) {
    let total = 0;
    const first = Math.max(0, i - FORECAST_WINDOW_COUNT + 1);
    for (let w = first; w <= i; w++) total += windows[w]!;
    const elapsed = (i + 1) * WINDOW_TICK;
    const exportsPerMinute =
      elapsed < ROLLING_WINDOW_TICKS
        ? total * (ROLLING_WINDOW_TICKS / elapsed)
        : total;
    samples.push({
      tick: startTick + elapsed,
      exportsPerMinute,
    });
  }
  return samples;
}

export function buildForecastSeries(
  commitTick: number,
  windows: number[],
  anchorExportsPerMinute: number,
): ChartSample[] {
  const anchor: ChartSample = { tick: commitTick, exportsPerMinute: anchorExportsPerMinute };
  return [anchor, ...windowsToPerMinuteSamples(windows, commitTick)];
}

interface CumulativePoint {
  tick: number;
  exports: number;
}

function seedCumulative(state: WorldState): CumulativePoint[] {
  if (state.tick <= 0) return [{ tick: 0, exports: state.exports }];
  const windows = state.stats.exportsByWindow;
  if (windows.length > 0 && state.tick % WINDOW_TICK === 0 && windows.length === state.tick / WINDOW_TICK) {
    const points: CumulativePoint[] = [{ tick: 0, exports: 0 }];
    let total = 0;
    for (let i = 0; i < windows.length; i++) {
      total += windows[i]!;
      points.push({ tick: (i + 1) * WINDOW_TICK, exports: total });
    }
    const last = points[points.length - 1]!;
    if (last.exports !== state.exports) last.exports = state.exports;
    return points;
  }
  return [
    { tick: 0, exports: 0 },
    { tick: state.tick, exports: state.exports },
  ];
}

function exportsAt(points: CumulativePoint[], tick: number): number {
  if (points.length === 0) return 0;
  if (tick <= points[0]!.tick) return points[0]!.exports;
  const last = points[points.length - 1]!;
  if (tick >= last.tick) return last.exports;
  for (let i = 1; i < points.length; i++) {
    const right = points[i]!;
    if (tick <= right.tick) {
      const left = points[i - 1]!;
      const span = right.tick - left.tick;
      if (span <= 0) return right.exports;
      const ratio = (tick - left.tick) / span;
      return left.exports + (right.exports - left.exports) * ratio;
    }
  }
  return last.exports;
}

function rollingExportsPerMinute(points: CumulativePoint[], tick: number): number {
  if (tick < ROLLING_WINDOW_TICKS) {
    const exports = exportsAt(points, tick);
    return tick <= 0 ? 0 : exports * (ROLLING_WINDOW_TICKS / tick);
  }
  return exportsAt(points, tick) - exportsAt(points, tick - ROLLING_WINDOW_TICKS);
}

export function createChartTracker(initialState: WorldState): ChartTracker {
  const cumulative = seedCumulative(initialState);
  const referenceExportsPerMinute = rollingExportsPerMinute(cumulative, initialState.tick);
  const samples: ChartSample[] = [];
  const markers: ChartMarker[] = [];
  const forecasts: ChartForecast[] = [];
  const seedStart = Math.max(
    0,
    Math.ceil((initialState.tick - CHART_WINDOW_TICKS) / CHART_SAMPLE_INTERVAL_TICKS) *
      CHART_SAMPLE_INTERVAL_TICKS,
  );
  for (
    let tick = seedStart;
    tick <= initialState.tick;
    tick += CHART_SAMPLE_INTERVAL_TICKS
  ) {
    if (tick <= 0) continue;
    samples.push({ tick, exportsPerMinute: rollingExportsPerMinute(cumulative, tick) });
  }
  let currentTick = initialState.tick;
  let lastSampleTick = samples.length > 0 ? samples[samples.length - 1]!.tick : initialState.tick;

  return {
    recordState(state: WorldState): boolean {
      currentTick = state.tick;
      const lastPoint = cumulative[cumulative.length - 1];
      if (lastPoint !== undefined && lastPoint.tick === state.tick) {
        lastPoint.exports = state.exports;
      } else {
        cumulative.push({ tick: state.tick, exports: state.exports });
      }
      while (
        cumulative.length > 2 &&
        cumulative[1]!.tick < state.tick - (CHART_WINDOW_TICKS + ROLLING_WINDOW_TICKS)
      ) {
        cumulative.shift();
      }
      if (
        state.tick % CHART_SAMPLE_INTERVAL_TICKS !== 0 ||
        state.tick === lastSampleTick
      ) {
        return false;
      }
      samples.push({
        tick: state.tick,
        exportsPerMinute: rollingExportsPerMinute(cumulative, state.tick),
      });
      lastSampleTick = state.tick;
      while (samples.length > 0 && samples[0]!.tick < state.tick - CHART_WINDOW_TICKS) {
        samples.shift();
      }
      return true;
    },
    addMarker(tick: number, kind: ChartMarkerKind): boolean {
      for (let i = 0; i < markers.length; i++) {
        if (markers[i]!.tick === tick && markers[i]!.kind === kind) return false;
      }
      markers.push({ tick, kind });
      markers.sort((a, b) => (a.tick !== b.tick ? a.tick - b.tick : a.kind.localeCompare(b.kind)));
      while (markers.length > 0 && markers[0]!.tick < currentTick - CHART_WINDOW_TICKS) {
        markers.shift();
      }
      return true;
    },
    addCommitForecast(
      tick: number,
      withoutChangeWindows: number[],
      withChangeWindows: number[],
    ): boolean {
      let anchorRate = 0;
      for (let i = 0; i < samples.length; i++) {
        if (samples[i]!.tick <= tick) anchorRate = samples[i]!.exportsPerMinute;
        else break;
      }
      const forecast: ChartForecast = {
        tick,
        withoutChange: buildForecastSeries(tick, withoutChangeWindows, anchorRate),
        withChange: buildForecastSeries(tick, withChangeWindows, anchorRate),
      };
      const existingIndex = forecasts.findIndex((entry) => entry.tick === tick);
      if (existingIndex >= 0) {
        forecasts[existingIndex] = forecast;
      } else {
        forecasts.push(forecast);
      }
      forecasts.sort((a, b) => a.tick - b.tick);
      while (
        forecasts.length > 0 &&
        forecasts[0]!.tick < currentTick - (CHART_WINDOW_TICKS + CHART_FORECAST_TICKS)
      ) {
        forecasts.shift();
      }
      while (forecasts.length > 4) forecasts.shift();
      return true;
    },
    snapshot(): ChartData {
      return {
        samples: samples.slice(),
        markers: markers.slice(),
        forecasts: forecasts.slice(),
        referenceExportsPerMinute,
      };
    },
  };
}
