import { describe, expect, it } from 'vitest';
import type { MachineKind } from '../src/contracts';
import { splitRiverScenario } from '../src/scenarios/split-river';
import {
  MACHINE_BUILDERS,
  machineBuilderFor,
  machineBuilderKey,
} from '../src/web/machine-builders';

describe('machine visual builders (WP8 step 3)', () => {
  it('provides a distinct builder for every machine kind and the backup mine', () => {
    const kinds: MachineKind[] = ['mine', 'smelter', 'refinery', 'mill', 'assembly', 'dock'];
    for (const kind of kinds) {
      expect(typeof MACHINE_BUILDERS[kind]).toBe('function');
    }
    expect(typeof MACHINE_BUILDERS.mine_backup).toBe('function');
    expect(MACHINE_BUILDERS.mine_backup).not.toBe(MACHINE_BUILDERS.mine);
    expect(new Set(kinds.map((kind) => MACHINE_BUILDERS[kind])).size).toBe(kinds.length);

    const backup = splitRiverScenario.machines.find((machine) => machine.id === 'mine_backup')!;
    expect(machineBuilderKey(backup)).toBe('mine_backup');
    expect(machineBuilderFor(backup)).toBe(MACHINE_BUILDERS.mine_backup);
    for (const def of splitRiverScenario.machines) {
      const Builder = machineBuilderFor(def);
      const status = def.startsEnabled ? 'running' : 'disabled';
      const element = Builder({ def, status, enabled: def.startsEnabled });
      expect(element).toBeTruthy();
      expect(element.type).toBeDefined();
    }
  });
});
