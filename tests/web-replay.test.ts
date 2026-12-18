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

  it('fails cleanly without a run.start record', () => {
    const result = replayRunLog([]);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('run.start');
  });
});
