import { describe, expect, it } from 'vitest';
import { splitRiverScenario } from '../src/scenarios/split-river';
import { createWorld } from '../src/sim';
import {
  BANK_HEIGHT,
  BATTERY_BAR_COUNT,
  BELT_LUMP_COUNT,
  MACHINE_HEIGHT_SCALE,
  NIGHT_DIM_FACTOR,
  TALL_PART_HEIGHT_SCALE,
  POWER_SCENERY_X,
  POWER_SCENERY_Z,
  RIVER_CENTER_X,
  RIVER_END_X,
  RIVER_START_X,
  bankSpecs,
  batteryLitBars,
  beltLumpPhase,
  cargoColor,
  dockDropState,
  gridToWorld,
  interpolatedUnitPosition,
  junctionSpecs,
  localToWorldXZ,
  machineAccentColor,
  machineStatusColor,
  nightDimmedIntensity,
  roadDashOffsets,
  unitPositionAt,
} from '../src/web/scene-utils';

describe('web 3D scene utilities (WP5 step 2)', () => {
  it('maps grid coordinates directly into a 32 x 24 world plane', () => {
    expect(gridToWorld(splitRiverScenario, 0, 0)).toEqual([0, 0]);
    expect(gridToWorld(splitRiverScenario, 32, 24)).toEqual([32, 24]);
    expect(gridToWorld(splitRiverScenario, 20, 10)).toEqual([20, 10]);
  });

  it('places a unit at a node or partway along an edge', () => {
    const state = createWorld(splitRiverScenario, 1);
    const unit = state.units[0]!;
    unit.at = { kind: 'node', node: 'e_hub' };
    expect(unitPositionAt(splitRiverScenario, state, unit)).toEqual({ x: 20, z: 10 });

    unit.at = { kind: 'edge', edge: 'e_cw_ce', t: 3, tEnd: 54 };
    const onEdge = unitPositionAt(splitRiverScenario, state, unit);
    expect(onEdge.x).toBeCloseTo(14 + 3 * (3 / 54));
    expect(onEdge.z).toBeCloseTo(10);
  });

  it('interpolates between the previous and latest state for a unit', () => {
    const previous = createWorld(splitRiverScenario, 1);
    const latest = createWorld(splitRiverScenario, 1);
    previous.units[0]!.at = { kind: 'node', node: 'w_hub' };
    latest.units[0]!.at = { kind: 'node', node: 'ce' };
    const mid = interpolatedUnitPosition(
      splitRiverScenario,
      previous,
      latest,
      latest.units[0]!,
      0.5,
    );
    expect(mid.x).toBeCloseTo(14.5);
    expect(mid.z).toBeCloseTo(10);
    const current = interpolatedUnitPosition(
      splitRiverScenario,
      null,
      latest,
      latest.units[0]!,
      0.5,
    );
    expect(current).toEqual({ x: 17, z: 10 });
  });

  it('offsets waiting units at the same node back along an incoming edge', () => {
    const state = createWorld(splitRiverScenario, 1);
    const first = state.units[0]!;
    const second = state.units[1]!;
    first.at = { kind: 'node', node: 'cw' };
    second.at = { kind: 'node', node: 'cw' };
    first.wait = 2;
    second.wait = 2;
    const firstPosition = unitPositionAt(splitRiverScenario, state, first);
    const secondPosition = unitPositionAt(splitRiverScenario, state, second);
    expect(firstPosition.x).toBeLessThan(14);
    expect(secondPosition.x).toBeLessThan(firstPosition.x);
    expect(firstPosition.z).toBeCloseTo(10);
    expect(secondPosition.z).toBeCloseTo(10);
  });

  it('provides cargo and power-state colors', () => {
    expect(cargoColor(null)).toBe('#e2e8f0');
    expect(cargoColor('plate')).not.toBe(cargoColor('module'));
    expect(machineStatusColor('running')).not.toBe(machineStatusColor('unpowered'));
    expect(machineStatusColor('disabled')).toBe('#334155');
  });

  it('builds two 0.4-high banks either side of the recessed river', () => {
    expect(BANK_HEIGHT).toBe(0.4);
    expect(RIVER_START_X).toBe(15);
    expect(RIVER_END_X).toBe(16);
    expect(RIVER_CENTER_X).toBe(15.5);
    const banks = bankSpecs(splitRiverScenario);
    expect(banks.map((bank) => bank.id)).toEqual(['west', 'east']);
    expect(banks[0]!.x - banks[0]!.width / 2).toBe(0);
    expect(banks[0]!.x + banks[0]!.width / 2).toBe(RIVER_START_X);
    expect(banks[1]!.x - banks[1]!.width / 2).toBe(RIVER_END_X);
    expect(banks[1]!.x + banks[1]!.width / 2).toBe(splitRiverScenario.grid.w);
    for (const bank of banks) {
      expect(bank.height).toBe(0.4);
      expect(bank.depth).toBe(splitRiverScenario.grid.h);
      expect(bank.z).toBe(splitRiverScenario.grid.h / 2);
    }
  });

  it('places a junction disc at each non-machine node', () => {
    const junctions = junctionSpecs(splitRiverScenario);
    expect(junctions.map((entry) => entry.id)).toEqual([
      'w_hub',
      'cw',
      'ce',
      'sw',
      'se',
      'e_hub',
    ]);
    const cw = junctions.find((entry) => entry.id === 'cw')!;
    expect([cw.x, cw.z]).toEqual([14, 10]);
    expect(junctions.some((entry) => entry.id === 'mine_iron')).toBe(false);
  });

  it('spaces road centre-line dashes inside the road strip', () => {
    const offsets = roadDashOffsets(4);
    expect(offsets.length).toBeGreaterThan(0);
    expect(offsets[0]).toBe(-1.5);
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i]! - offsets[i - 1]!).toBeCloseTo(1, 3);
    }
    expect(offsets[offsets.length - 1]!).toBeLessThanOrEqual(4 / 2 - 0.25);
    expect(roadDashOffsets(0.5)).toEqual([]);
  });

  it('moves belt lumps at the belt interval rate and loops cleanly', () => {
    expect(BELT_LUMP_COUNT).toBe(3);
    const phase0 = beltLumpPhase(0, 20, 0);
    const phase1 = beltLumpPhase(20, 20, 0);
    expect(phase0).toBe(0);
    expect(phase1).toBeCloseTo(1 / 3, 6);
    expect(beltLumpPhase(60, 20, 0)).toBeCloseTo(0, 6);
    expect(beltLumpPhase(20, 20, 1)).toBeCloseTo(2 / 3, 6);
    expect(beltLumpPhase(20, 20, 2)).toBeCloseTo(0, 6);
  });

  it('drops an export container then shrinks it over three seconds', () => {
    expect(dockDropState(0)).toEqual({ y: 2.8, scale: 1, visible: true });
    const landed = dockDropState(0.35);
    expect(landed.y).toBeCloseTo(1.62, 6);
    expect(landed.scale).toBe(1);
    expect(landed.visible).toBe(true);
    expect(dockDropState(2).scale).toBe(1);
    expect(dockDropState(2.5).scale).toBeCloseTo(0.5, 6);
    expect(dockDropState(3).visible).toBe(false);
    expect(dockDropState(4).visible).toBe(false);
  });

  it('rotates hauler part offsets to face the direction of travel', () => {
    const forward = localToWorldXZ(10, 10, 0, 0, 0.5);
    expect(forward.x).toBeCloseTo(10, 6);
    expect(forward.z).toBeCloseTo(10.5, 6);
    const east = localToWorldXZ(10, 10, Math.PI / 2, 0, 0.5);
    expect(east.x).toBeCloseTo(10.5, 6);
    expect(east.z).toBeCloseTo(10, 6);
    const leftWheel = localToWorldXZ(10, 10, 0, -0.46, 0);
    expect(leftWheel.x).toBeCloseTo(9.54, 6);
    expect(leftWheel.z).toBeCloseTo(10, 6);
  });

  it('scales machine heights and gives each machine kind a saturated accent', () => {
    expect(MACHINE_HEIGHT_SCALE).toBe(1.6);
    expect(TALL_PART_HEIGHT_SCALE).toBe(2);
    const accents = ['mine', 'smelter', 'refinery', 'mill', 'assembly', 'dock'].map(
      machineAccentColor,
    );
    expect(new Set(accents).size).toBe(6);
    for (const accent of accents) expect(accent).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('places power scenery at grid (24, 20), lights battery bars and dims night to 55%', () => {
    expect([POWER_SCENERY_X, POWER_SCENERY_Z]).toEqual([24, 20]);
    expect(BATTERY_BAR_COUNT).toBe(8);
    expect(batteryLitBars(0)).toBe(0);
    expect(batteryLitBars(1)).toBe(1);
    expect(batteryLitBars(50)).toBe(4);
    expect(batteryLitBars(100)).toBe(8);
    expect(batteryLitBars(150)).toBe(8);
    expect(NIGHT_DIM_FACTOR).toBe(0.55);
    expect(nightDimmedIntensity(2.6, true)).toBe(2.6);
    expect(nightDimmedIntensity(2.6, false)).toBeCloseTo(2.6 * 0.55, 6);
  });
});
