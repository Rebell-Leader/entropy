import { describe, expect, it } from 'vitest';
import { splitRiverScenario } from '../src/scenarios/split-river';
import { createWorld } from '../src/sim';
import {
  cargoColor,
  gridToWorld,
  interpolatedUnitPosition,
  machineStatusColor,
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
});
