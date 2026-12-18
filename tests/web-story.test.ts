import { describe, expect, it } from 'vitest';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { fork, tick } from '../src/sim';
import {
  CHART_SAMPLE_INTERVAL_TICKS,
  CHART_WINDOW_TICKS,
  ROLLING_WINDOW_TICKS,
  createChartTracker,
} from '../src/web/live-chart';
import { FORECAST_HORIZON } from '../src/web/interventions';
import {
  SCENE_PITCH_DEGREES,
  machineStatusWord,
  sceneCameraPosition,
  sceneCameraZoom,
} from '../src/web/scene-utils';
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

  it('frames the map north-facing with a 5% margin at 55 degrees', () => {
    expect(SCENE_PITCH_DEGREES).toBe(55);
    const position = sceneCameraPosition();
    expect(position[0]).toBe(16);
    expect(position[1]).toBeGreaterThan(0);
    expect(position[2]).toBeGreaterThan(12);
    const pitch = (Math.atan2(position[1], position[2] - 12) * 180) / Math.PI;
    expect(pitch).toBeCloseTo(55, 4);
    const zoomWide = sceneCameraZoom(1000, 600);
    const zoomTall = sceneCameraZoom(1000, 1200);
    expect(zoomWide).toBeGreaterThan(0);
    expect(zoomTall).toBeGreaterThanOrEqual(zoomWide);
    expect(sceneCameraZoom(1000, 600)).not.toBe(sceneCameraZoom(800, 600));
    const expected = Math.min(
      (1000 * 0.9) / 32,
      (600 * 0.9) / (24 * Math.sin((55 * Math.PI) / 180)),
    );
    expect(zoomWide).toBeCloseTo(expected, 5);
  });

  it('shows the status word only when a machine is not running', () => {
    expect(machineStatusWord('running')).toBeNull();
    expect(machineStatusWord('starved')).toBe('starved');
    expect(machineStatusWord('blocked')).toBe('blocked');
  });

  it('records rolling exports per minute every 10 ticks and chart markers', () => {
    const warm = fork(buildSplitRiverWarmStart(1));
    const tracker = createChartTracker(warm);
    const initial = tracker.snapshot();
    expect(initial.referenceExportsPerMinute).toBeGreaterThan(0);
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

  it('stores chart data and a 6-second commit banner', () => {
    useUiStore.getState().reset();
    const store = useUiStore.getState();
    store.setChartData({
      samples: [{ tick: 10, exportsPerMinute: 11 }],
      markers: [{ tick: 10, kind: 'command' }],
      referenceExportsPerMinute: 11,
    });
    expect(useUiStore.getState().chartSamples).toHaveLength(1);
    expect(useUiStore.getState().referenceExportsPerMinute).toBe(11);
    expect(COMMIT_BANNER_MS).toBe(6000);
    store.showCommitBanner({
      candidateId: 'g1-model-0-0',
      origin: 'model',
      diagnosis: 'fix copper lane',
      providerLabel: 'fixture',
      committedAt: 1000,
    });
    expect(useUiStore.getState().commitBanner?.diagnosis).toBe('fix copper lane');
    useUiStore.getState().clearCommitBanner();
    expect(useUiStore.getState().commitBanner).toBeNull();
    useUiStore.getState().reset();
  });
});
