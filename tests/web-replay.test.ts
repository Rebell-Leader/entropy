import { describe, expect, it } from 'vitest';
import type { Envelope, Policy } from '../src/contracts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import {
  applyCommand,
  defaultSettings,
  fork,
  hash,
  policyController,
  tick,
} from '../src/sim';
import { replayRunLog, type RunLogRecord } from '../src/web/replay-core';

const PHYSICS = { aetherite: null };

function buildLog(): RunLogRecord[] {
  const scenario = splitRiverScenario;
  const state = fork(buildSplitRiverWarmStart(1));
  const records: RunLogRecord[] = [
    {
      type: 'run.start',
      scenarioId: 'split-river',
      scenarioVersion: 1,
      engineVersion: '0.1.0',
      seed: 1,
      provider: 'fixture',
    },
    { type: 'checkpoint', tick: state.tick, hash: hash(state), exports: state.exports },
  ];

  const closeEnvelope: Envelope = {
    id: 'cmd-close',
    expectedRevision: state.revision,
    cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
  };
  const closeResult = applyCommand(scenario, state, closeEnvelope);
  expect(closeResult.ok).toBe(true);
  records.push({ type: 'command', tick: state.tick, envelope: closeEnvelope, result: closeResult });

  const defaultPolicy: Policy = {
    v: 1,
    name: 'default',
    base: defaultSettings(scenario),
    rules: [],
  };
  const defaultDecide = policyController(defaultPolicy);
  for (let t = 0; t < 100; t++) tick(scenario, state, PHYSICS, defaultDecide);
  records.push({ type: 'checkpoint', tick: state.tick, hash: hash(state), exports: state.exports });

  const secondPolicy: Policy = {
    v: 1,
    name: 'c2',
    base: {
      ...defaultSettings(scenario),
      backup: { enabled: true, minBatteryPct: 0 },
    },
    rules: [],
  };
  records.push({
    type: 'controller.register',
    id: 'c2',
    controller: { kind: 'policy', policy: secondPolicy },
  });
  records.push({
    type: 'controller.change',
    tick: 2600,
    before: defaultSettings(scenario),
    after: secondPolicy.base,
    phrases: ['switched the backup mine on'],
  });
  const commitEnvelope: Envelope = {
    id: 'cmd-commit',
    expectedRevision: state.revision,
    cmd: { kind: 'set_controller', controllerId: 'c2', candidateId: 'cand-c2' },
  };
  const commitResult = applyCommand(scenario, state, commitEnvelope);
  expect(commitResult.ok).toBe(true);
  records.push({ type: 'command', tick: state.tick, envelope: commitEnvelope, result: commitResult });

  const secondDecide = policyController(secondPolicy);
  for (let t = 0; t < 100; t++) {
    const decide = state.controllerId === 'c2' ? secondDecide : defaultDecide;
    tick(scenario, state, PHYSICS, decide);
  }
  records.push({ type: 'checkpoint', tick: state.tick, hash: hash(state), exports: state.exports });
  return records;
}

describe('run log replay (WP5 step 7)', () => {
  it('replays commands and controller commits offline and verifies every checksum', () => {
    const records = buildLog();
    const result = replayRunLog(records);
    expect(result.ok).toBe(true);
    expect(result.checked).toBe(3);
    expect(result.mismatches).toEqual([]);
    expect(result.message).toContain('verified 3 checkpoints');
  });

  it('reports a mismatch when a checkpoint checksum is tampered with', () => {
    const records = buildLog().map((record) =>
      record.type === 'checkpoint' && record.tick === 2600
        ? { ...record, hash: '00000000' }
        : record,
    );
    const result = replayRunLog(records);
    expect(result.ok).toBe(false);
    expect(result.mismatches).toHaveLength(1);
    expect(result.mismatches[0]!.tick).toBe(2600);
  });

  it('replays two searches at one revision with distinct ids and reproduces the final hash', () => {
    const scenario = splitRiverScenario;
    const state = fork(buildSplitRiverWarmStart(1));
    const revision = state.revision;
    const records: RunLogRecord[] = [
      {
        type: 'run.start',
        scenarioId: 'split-river',
        scenarioVersion: 1,
        engineVersion: '0.1.0',
        seed: 1,
        provider: 'fixture',
      },
      { type: 'checkpoint', tick: state.tick, hash: hash(state), exports: state.exports },
    ];
    const defaultPolicy: Policy = {
      v: 1,
      name: 'default',
      base: defaultSettings(scenario),
      rules: [],
    };
    const policyA: Policy = {
      v: 1,
      name: 'a',
      base: defaultSettings(scenario),
      rules: [],
    };
    const policyB: Policy = {
      v: 1,
      name: 'b',
      base: { ...defaultSettings(scenario), backup: { enabled: true, minBatteryPct: 0 } },
      rules: [],
    };
    const decideDefault = policyController(defaultPolicy);
    const decideA = policyController(policyA);
    const decideB = policyController(policyB);
    const decideFor = (id: string) =>
      id === 'ctrl_1_2400_1_1_g1-model-0-0'
        ? decideA
        : id === 'ctrl_1_2420_1_1_g1-model-0-0'
          ? decideB
          : decideDefault;
    const idA = 'ctrl_1_2400_1_1_g1-model-0-0';
    const idB = 'ctrl_1_2420_1_1_g1-model-0-0';
    records.push({ type: 'controller.register', id: idA, controller: { kind: 'policy', policy: policyA } });
    const envA: Envelope = {
      id: 'commit_1_2400_1_1_g1-model-0-0',
      expectedRevision: revision,
      cmd: { kind: 'set_controller', controllerId: idA, candidateId: 'g1-model-0-0' },
    };
    const resA = applyCommand(scenario, state, envA);
    expect(resA.ok).toBe(true);
    records.push({ type: 'command', tick: state.tick, envelope: envA, result: resA });
    for (let t = 0; t < 20; t++) {
      tick(scenario, state, PHYSICS, decideFor(state.controllerId));
    }
    records.push({ type: 'checkpoint', tick: state.tick, hash: hash(state), exports: state.exports });
    expect(state.revision).toBe(revision);

    records.push({ type: 'controller.register', id: idB, controller: { kind: 'policy', policy: policyB } });
    const envB: Envelope = {
      id: 'commit_1_2420_1_1_g1-model-0-0',
      expectedRevision: revision,
      cmd: { kind: 'set_controller', controllerId: idB, candidateId: 'g1-model-0-0' },
    };
    const resB = applyCommand(scenario, state, envB);
    expect(resB.ok).toBe(true);
    records.push({ type: 'command', tick: state.tick, envelope: envB, result: resB });
    for (let t = 0; t < 20; t++) {
      tick(scenario, state, PHYSICS, decideFor(state.controllerId));
    }
    records.push({ type: 'checkpoint', tick: state.tick, hash: hash(state), exports: state.exports });

    const result = replayRunLog(records);
    expect(result.ok).toBe(true);
    expect(result.checked).toBe(3);
    expect(result.mismatches).toEqual([]);
  });

  it('fails cleanly without a run.start record', () => {
    const result = replayRunLog([]);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('run.start');
  });
});
