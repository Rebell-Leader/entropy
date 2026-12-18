import { describe, expect, it } from 'vitest';
import { PlayerCommandSchema } from '../src/contracts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { createWorld, fork } from '../src/sim';
import {
  crossingQueueCount,
  forecastExports,
  presetsFor,
} from '../src/web/interventions';

describe('web interventions (WP5 step 3)', () => {
  it('offers three valid presets for a selected crossing', () => {
    const presets = presetsFor(splitRiverScenario, {
      kind: 'crossing',
      id: 'bridge_central',
    });
    expect(presets).toHaveLength(3);
    for (const preset of presets) {
      expect(PlayerCommandSchema.safeParse(preset.command).success).toBe(true);
    }
    expect(presets[0]!.command).toEqual({
      kind: 'close_crossing',
      target: 'bridge_central',
      durationTicks: 600,
    });
    expect(presets[2]!.command).toEqual({ kind: 'add_units', count: 2 });
  });

  it('offers three valid presets for a selected machine', () => {
    const presets = presetsFor(splitRiverScenario, { kind: 'machine', id: 'smelter' });
    expect(presets).toHaveLength(3);
    for (const preset of presets) {
      expect(PlayerCommandSchema.safeParse(preset.command).success).toBe(true);
    }
    expect(presets[0]!.command).toEqual({
      kind: 'slow_machine',
      target: 'smelter',
      factor: 2,
      durationTicks: 300,
    });
  });

  it('counts units queued at a crossing from the live state', () => {
    const state = createWorld(splitRiverScenario, 1);
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'cw' };
    unit.job = {
      lane: 'cu',
      qty: 2,
      phase: 'to_source',
      path: ['e_cw_ce', 'e_ce_e_hub'],
      busyUntil: 0,
    };
    expect(crossingQueueCount(splitRiverScenario, state, 'bridge_central')).toBe(1);
    expect(crossingQueueCount(splitRiverScenario, state, 'bridge_south')).toBe(0);
  });

  it('shows a lower forecast for closing the central bridge than the current snapshot', async () => {
    const warm = fork(buildSplitRiverWarmStart(1));
    const baseline = await forecastExports(splitRiverScenario, warm);
    const closed = await forecastExports(splitRiverScenario, warm, {
      kind: 'close_crossing',
      target: 'bridge_central',
      durationTicks: 600,
    });
    expect(baseline).toBeGreaterThan(0);
    expect(closed).toBeGreaterThan(0);
    expect(closed).toBeLessThan(baseline);
  });
});
