import { describe, expect, it } from 'vitest';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { defaultSettings, fork, tick } from '../src/sim';
import {
  CHART_FORECAST_TICKS,
  CHART_SAMPLE_INTERVAL_TICKS,
  CHART_WINDOW_TICKS,
  ROLLING_WINDOW_TICKS,
  buildForecastSeries,
  chartDomain,
  createChartTracker,
  formatExportsPerMinute,
  windowsToPerMinuteSamples,
} from '../src/web/live-chart';
import { exportsForecastLabel } from '../src/web/candidate-utils';
import { FORECAST_HORIZON } from '../src/web/interventions';
import {
  MACHINE_LABEL_OFFSETS,
  SCENE_LIGHT_POSITION,
  SCENE_LIGHT_TARGET,
  SCENE_PITCH_DEGREES,
  SCENE_SHADOW_EXTENT,
  SCENE_SHADOW_MAP_SIZE,
  bridgeLabelPosition,
  machineLabelPosition,
  machineLabelRect,
  machineStatusWord,
  sceneCameraPosition,
  sceneCameraZoom,
} from '../src/web/scene-utils';
import { settingsChangeSummary } from '../src/web/settings-diff';
import { providerFooterHint } from '../src/web/search-client';
import { COMMIT_BANNER_MS, useUiStore } from '../src/web/store';

describe('story on screen and scene readability (steer 2026-12-18 14:35)', () => {
  it('uses one 2,400-tick horizon for every forecast', () => {
    expect(FORECAST_HORIZON).toBe(2400);
  });

  it('binds the footer hint to the provider label', () => {
    expect(providerFooterHint('fixture')).toContain('fixture');
    expect(providerFooterHint('live')).toContain('live');
    expect(providerFooterHint('fixture')).not.toBe(providerFooterHint('live'));
  });

  it('frames the map north-facing at 50 degrees with a south-west key light', () => {
    expect(SCENE_PITCH_DEGREES).toBe(50);
    const position = sceneCameraPosition();
    expect(position[0]).toBe(16);
    expect(position[1]).toBeGreaterThan(0);
    expect(position[2]).toBeGreaterThan(12);
    const pitch = (Math.atan2(position[1], position[2] - 12) * 180) / Math.PI;
    expect(pitch).toBeCloseTo(50, 4);
    const zoomWide = sceneCameraZoom(1000, 600);
    const zoomTall = sceneCameraZoom(1000, 1200);
    expect(zoomWide).toBeGreaterThan(0);
    expect(zoomTall).toBeGreaterThanOrEqual(zoomWide);
    expect(sceneCameraZoom(1000, 600)).not.toBe(sceneCameraZoom(800, 600));
    const expected = Math.min(
      (1000 * 0.94) / 32,
      (600 * 0.94) / (24 * Math.sin((50 * Math.PI) / 180)),
    );
    expect(zoomWide).toBeCloseTo(expected, 5);
    expect(SCENE_LIGHT_TARGET).toEqual([16, 0, 12]);
    expect(SCENE_LIGHT_POSITION[0]).toBeLessThan(SCENE_LIGHT_TARGET[0]);
    expect(SCENE_LIGHT_POSITION[2]).toBeGreaterThan(SCENE_LIGHT_TARGET[2]);
    expect(SCENE_LIGHT_POSITION[1]).toBeGreaterThan(0);
    expect(SCENE_SHADOW_MAP_SIZE).toBe(1024);
    expect(SCENE_SHADOW_EXTENT).toBeGreaterThanOrEqual(20);
  });

  it('shows the status word only when a machine is not running', () => {
    expect(machineStatusWord('running')).toBeNull();
    expect(machineStatusWord('starved')).toBe('starved');
    expect(machineStatusWord('blocked')).toBe('blocked');
  });

  it('formats exports per minute with one decimal everywhere', () => {
    expect(formatExportsPerMinute(13.799999999999997)).toBe('13.8');
    expect(formatExportsPerMinute(11)).toBe('11.0');
    expect(formatExportsPerMinute(0.04)).toBe('0.0');
  });

  it('labels a committed forecast against the running controller with one source', () => {
    expect(exportsForecastLabel(41, 32)).toBe('41 (+9 vs 32)');
    expect(exportsForecastLabel(29, 32)).toBe('29 (-3 vs 32)');
    expect(exportsForecastLabel(41, null)).toBe('41');
  });

  it('extends the chart to the right of now by 2,400 ticks', () => {
    expect(CHART_FORECAST_TICKS).toBe(2400);
    expect(chartDomain(5000)).toEqual({ startTick: 1400, endTick: 7400 });
    expect(chartDomain(0)).toEqual({ startTick: 0, endTick: 3000 });
    expect(chartDomain(3600)).toEqual({ startTick: 0, endTick: 6000 });
  });

  it('converts forecast windows to rolling exports per minute like the live line', () => {
    const samples = windowsToPerMinuteSamples([1, 2, 3, 4, 5, 6, 7], 2400);
    expect(samples).toHaveLength(7);
    expect(samples[0]).toEqual({ tick: 2500, exportsPerMinute: 6 });
    expect(samples[1]).toEqual({ tick: 2600, exportsPerMinute: 9 });
    expect(samples[5]).toEqual({ tick: 3000, exportsPerMinute: 21 });
    expect(samples[6]).toEqual({ tick: 3100, exportsPerMinute: 27 });
  });

  it('builds a forecast series from the commit tick through commit + 2,400 ticks', () => {
    const windows = Array.from({ length: 24 }, (_, index) => index + 1);
    const series = buildForecastSeries(2400, windows, 11);
    expect(series.length).toBe(25);
    expect(series[0]).toEqual({ tick: 2400, exportsPerMinute: 11 });
    expect(series[1]!.tick).toBe(2500);
    expect(series[24]!.tick).toBe(4800);
    expect(series[24]!.exportsPerMinute).toBe(
      windows.slice(18, 24).reduce((total, value) => total + value, 0),
    );
    expect(CHART_FORECAST_TICKS).toBe(2400);
  });

  it('records commit forecasts without and with the change from the commit tick', () => {
    const warm = fork(buildSplitRiverWarmStart(1));
    const tracker = createChartTracker(warm);
    const anchorRate = tracker.snapshot().samples[tracker.snapshot().samples.length - 1]!
      .exportsPerMinute;
    expect(tracker.addCommitForecast(2400, [1, 2, 3], [4, 5, 6])).toBe(true);
    expect(tracker.addCommitForecast(2400, [2, 3, 4], [5, 6, 7])).toBe(true);
    const forecasts = tracker.snapshot().forecasts;
    expect(forecasts).toHaveLength(1);
    expect(forecasts[0]!.tick).toBe(2400);
    expect(forecasts[0]!.withoutChange[0]).toEqual({ tick: 2400, exportsPerMinute: anchorRate });
    expect(forecasts[0]!.withChange[0]).toEqual({ tick: 2400, exportsPerMinute: anchorRate });
    expect(forecasts[0]!.withoutChange[1]!.exportsPerMinute).toBe(12);
    expect(forecasts[0]!.withChange[1]!.exportsPerMinute).toBe(30);
    expect(forecasts[0]!.withoutChange[2]!.exportsPerMinute).toBe(15);
    expect(forecasts[0]!.withChange[2]!.exportsPerMinute).toBe(33);
  });

  it('keeps one forecast pair: without-change from the first commit and with-change from the latest', () => {
    const tracker = createChartTracker(fork(buildSplitRiverWarmStart(1)));
    expect(tracker.addCommitForecast(2400, [1, 2, 3], [4, 5, 6])).toBe(true);
    expect(tracker.addCommitForecast(2410, [9, 9, 9], [5, 6, 7])).toBe(true);
    const forecasts = tracker.snapshot().forecasts;
    expect(forecasts).toHaveLength(1);
    expect(forecasts[0]!.tick).toBe(2400);
    expect(forecasts[0]!.withoutChange[1]).toEqual({ tick: 2500, exportsPerMinute: 6 });
    expect(forecasts[0]!.withChange[0]!.tick).toBe(2410);
    expect(forecasts[0]!.withChange[1]).toEqual({ tick: 2510, exportsPerMinute: 30 });
    tracker.clearForecasts();
    expect(tracker.snapshot().forecasts).toEqual([]);
  });

  it('records rolling exports per minute every 10 ticks and chart markers', () => {
    const warm = fork(buildSplitRiverWarmStart(1));
    const tracker = createChartTracker(warm);
    const initial = tracker.snapshot();
    expect(initial.referenceExportsPerMinute).toBeGreaterThan(0);
    expect(initial.forecasts).toEqual([]);
    expect(initial.samples.length).toBeGreaterThan(0);
    expect(initial.samples[initial.samples.length - 1]!.tick).toBe(warm.tick);
    expect(initial.samples[initial.samples.length - 1]!.exportsPerMinute).toBe(
      initial.referenceExportsPerMinute,
    );

    const state = fork(warm);
    for (let i = 0; i < CHART_SAMPLE_INTERVAL_TICKS; i++) {
      tick(splitRiverScenario, state, { aetherite: null }, () => ({}));
      const updated = tracker.recordState(state);
      expect(updated).toBe(i === CHART_SAMPLE_INTERVAL_TICKS - 1);
    }
    const after = tracker.snapshot();
    expect(after.samples[after.samples.length - 1]!.tick).toBe(
      warm.tick + CHART_SAMPLE_INTERVAL_TICKS,
    );
    expect(tracker.addMarker(warm.tick + 5, 'command')).toBe(true);
    expect(tracker.addMarker(warm.tick + 5, 'command')).toBe(false);
    expect(tracker.addMarker(warm.tick + 8, 'commit')).toBe(true);
    expect(tracker.snapshot().markers).toHaveLength(2);
    expect(CHART_WINDOW_TICKS).toBe(3600);
    expect(ROLLING_WINDOW_TICKS).toBe(600);
  });

  it('gives every machine a label entry and non-overlapping label rectangles at 1,280 × 720', () => {
    const ids = splitRiverScenario.machines.map((machine) => machine.id);
    for (const id of ids) {
      expect(Object.prototype.hasOwnProperty.call(MACHINE_LABEL_OFFSETS, id)).toBe(true);
    }
    expect(MACHINE_LABEL_OFFSETS.mine_iron).toEqual([0, -1.5]);
    expect(MACHINE_LABEL_OFFSETS.assembly).toEqual([0, 1.6]);
    expect(MACHINE_LABEL_OFFSETS.dock).toEqual([1.2, -1.5]);

    const positions = splitRiverScenario.machines.map((machine) => ({
      id: machine.id,
      node: splitRiverScenario.nodes.find((candidate) => candidate.id === machine.node)!,
      position: machineLabelPosition(splitRiverScenario, machine.id)!,
    }));
    expect(positions).toHaveLength(8);
    for (let i = 0; i < positions.length; i++) {
      expect(positions[i]!.position).not.toBeNull();
      expect(positions[i]!.position[0]).toBeGreaterThanOrEqual(0);
      expect(positions[i]!.position[0]).toBeLessThanOrEqual(32);
      expect(positions[i]!.position[1]).toBeGreaterThanOrEqual(0);
      expect(positions[i]!.position[1]).toBeLessThanOrEqual(24);
      for (let j = i + 1; j < positions.length; j++) {
        const distance = Math.hypot(
          positions[i]!.position[0] - positions[j]!.position[0],
          positions[i]!.position[1] - positions[j]!.position[1],
        );
        expect(distance).toBeGreaterThan(2.5);
      }
    }

    for (const [canvasWidth, canvasHeight] of [
      [1280, 720],
      [680, 340],
    ] as const) {
      const rects = ids.map(
        (id) => machineLabelRect(splitRiverScenario, id, canvasWidth, canvasHeight, 'unpowered')!,
      );
      expect(rects).toHaveLength(8);
      for (const rect of rects) {
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.top).toBeGreaterThanOrEqual(0);
        expect(rect.right).toBeLessThanOrEqual(canvasWidth);
        expect(rect.bottom).toBeLessThanOrEqual(canvasHeight);
      }
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i]!;
          const b = rects[j]!;
          const overlap =
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          expect(overlap, `${a.id} overlaps ${b.id} at ${canvasWidth}x${canvasHeight}`).toBe(false);
        }
      }
    }

    const bridgePositions = splitRiverScenario.crossings.map((crossing) => ({
      id: crossing.id,
      position: bridgeLabelPosition(splitRiverScenario, crossing.id)!,
    }));
    for (const bridge of bridgePositions) {
      for (const machine of positions) {
        const distance = Math.hypot(
          bridge.position[0] - machine.position[0],
          bridge.position[1] - machine.position[1],
        );
        expect(distance).toBeGreaterThan(2.5);
      }
    }
  });

  it('summarizes up to three settings changes in plain words', () => {
    const before = defaultSettings(splitRiverScenario);
    const after = structuredClone(before);
    after.backup.enabled = true;
    after.routing = 'least_congested';
    const copper = after.lanes.find((lane) => lane.lane === 'cu');
    copper!.weight = 3;
    const gear = after.lanes.find((lane) => lane.lane === 'ge');
    gear!.minUnits = 2;
    expect(settingsChangeSummary(before, after)).toBe(
      'backup mine off → on · copper lane weight 5 → 3 · routing shortest → least congested',
    );
    expect(settingsChangeSummary(before, structuredClone(before))).toBeNull();
  });

  it('stores chart data and a 6-second commit banner', () => {
    useUiStore.getState().reset();
    const store = useUiStore.getState();
    store.setChartData({
      samples: [{ tick: 10, exportsPerMinute: 11 }],
      markers: [{ tick: 10, kind: 'command' }],
      forecasts: [
        {
          tick: 10,
          withoutChange: [{ tick: 20, exportsPerMinute: 9 }],
          withChange: [{ tick: 20, exportsPerMinute: 12 }],
        },
      ],
      referenceExportsPerMinute: 11,
    });
    expect(useUiStore.getState().chartSamples).toHaveLength(1);
    expect(useUiStore.getState().chartForecasts).toHaveLength(1);
    expect(useUiStore.getState().referenceExportsPerMinute).toBe(11);
    expect(COMMIT_BANNER_MS).toBe(6000);
    store.showCommitBanner({
      candidateId: 'g1-model-0-0',
      origin: 'model',
      diagnosis: 'fix copper lane',
      providerLabel: 'fixture',
      committedAt: 1000,
      changes: null,
    });
    expect(useUiStore.getState().commitBanner?.diagnosis).toBe('fix copper lane');
    store.updateCommitBannerChanges('g1-model-0-0', 'backup mine off → on');
    expect(useUiStore.getState().commitBanner?.changes).toBe('backup mine off → on');
    store.setCommitChanges({
      candidateId: 'g1-model-0-0',
      changes: 'backup mine off → on',
    });
    expect(useUiStore.getState().commitChanges?.changes).toBe('backup mine off → on');
    useUiStore.getState().clearCommitBanner();
    expect(useUiStore.getState().commitBanner).toBeNull();
    useUiStore.getState().reset();
    expect(useUiStore.getState().commitChanges).toBeNull();
  });
});
