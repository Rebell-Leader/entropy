import { describe, expect, it } from 'vitest';
import type { Envelope, PlayerCommand, SystemCommand } from '../src/contracts';
import { applyCommand, createWorld, hash, tick } from '../src/sim';
import { tinyScenario } from '../src/scenarios/tiny';

const physics = { aetherite: null };
const noopDecide = () => ({});

function envelope(
  id: string,
  cmd: PlayerCommand | SystemCommand,
  expectedRevision: number | null = null,
): Envelope {
  return { id, expectedRevision, cmd };
}

describe('applyCommand (docs/04 §7)', () => {
  it('accepts a player command, bumps revision, queues it for tick + 1, and does not apply it directly', () => {
    const state = createWorld(tinyScenario, 1);
    const env = envelope('c1', { kind: 'add_units', count: 2 });

    const result = applyCommand(tinyScenario, state, env);

    expect(result).toEqual({ ok: true, effectiveTick: 1, revision: 1 });
    expect(state.revision).toBe(1);
    expect(state.pending).toEqual([{ envelope: env, effectiveTick: 1 }]);
    expect(state.seenCommandIds).toEqual(['c1']);
    expect(state.units).toHaveLength(2);

    // Current tick is 0; the pending command is due at tick 1.
    tick(tinyScenario, state, physics, noopDecide);
    expect(state.units).toHaveLength(2);
    tick(tinyScenario, state, physics, noopDecide);
    expect(state.units).toHaveLength(4);
  });

  it('accepts every player command kind and the correct numeric bounds', () => {
    const commands: PlayerCommand[] = [
      { kind: 'close_crossing', target: 'bridge_tiny', durationTicks: 100 },
      { kind: 'cut_power', source: 'solar', pct: 10, durationTicks: 1 },
      { kind: 'slow_machine', target: 'mine_t', factor: 2, durationTicks: 1 },
      { kind: 'slow_loaded_units', factor: 4, durationTicks: 1 },
      { kind: 'add_units', count: 6 },
    ];
    for (let i = 0; i < commands.length; i++) {
      const state = createWorld(tinyScenario, 1);
      const result = applyCommand(tinyScenario, state, envelope(`c${i}`, commands[i]!));
      expect(result.ok, commands[i]!.kind).toBe(true);
    }
  });

  it('accepts set_controller only with a matching expectedRevision and does not bump revision', () => {
    const state = createWorld(tinyScenario, 1);
    state.revision = 3;

    const result = applyCommand(
      tinyScenario,
      state,
      envelope(
        'sys1',
        { kind: 'set_controller', controllerId: 'ctrl_a', candidateId: 'cand_1' },
        3,
      ),
    );

    expect(result).toEqual({ ok: true, effectiveTick: 1, revision: 3 });
    expect(state.revision).toBe(3);
    expect(state.pending).toHaveLength(1);
    expect(state.seenCommandIds).toEqual(['sys1']);
  });

  it('rejects duplicate_id without changing anything', () => {
    const state = createWorld(tinyScenario, 1);
    expect(applyCommand(tinyScenario, state, envelope('dup', { kind: 'add_units', count: 1 })).ok).toBe(true);
    const before = hash(state);

    const result = applyCommand(tinyScenario, state, envelope('dup', { kind: 'add_units', count: 2 }));

    expect(result).toEqual({ ok: false, reason: 'duplicate_id' });
    expect(hash(state)).toBe(before);
  });

  it('rejects stale_revision for player commands and set_controller, including null on set_controller', () => {
    const state = createWorld(tinyScenario, 1);
    state.revision = 4;
    const before = hash(state);

    expect(
      applyCommand(
        tinyScenario,
        state,
        envelope('c1', { kind: 'add_units', count: 1 }, 3),
      ),
    ).toEqual({ ok: false, reason: 'stale_revision' });

    expect(
      applyCommand(
        tinyScenario,
        state,
        envelope(
          'sys1',
          { kind: 'set_controller', controllerId: 'ctrl_a', candidateId: 'cand_1' },
          3,
        ),
      ),
    ).toEqual({ ok: false, reason: 'stale_revision' });

    expect(
      applyCommand(
        tinyScenario,
        state,
        envelope(
          'sys2',
          { kind: 'set_controller', controllerId: 'ctrl_a', candidateId: 'cand_1' },
          null,
        ),
      ),
    ).toEqual({ ok: false, reason: 'stale_revision' });

    expect(hash(state)).toBe(before);
  });

  it('rejects invalid_target for unknown crossings, machines, and power sources', () => {
    const cases: PlayerCommand[] = [
      { kind: 'close_crossing', target: 'missing_bridge', durationTicks: 100 },
      { kind: 'slow_machine', target: 'missing_machine', factor: 2, durationTicks: 100 },
      { kind: 'cut_power', source: 'wind' as 'solar', pct: 50, durationTicks: 100 },
    ];
    for (const cmd of cases) {
      const state = createWorld(tinyScenario, 1);
      const before = hash(state);
      expect(applyCommand(tinyScenario, state, envelope('bad', cmd))).toEqual({
        ok: false,
        reason: 'invalid_target',
      });
      expect(hash(state)).toBe(before);
    }
  });

  it('rejects out_of_bounds for every bounded numeric field', () => {
    const cases: PlayerCommand[] = [
      { kind: 'close_crossing', target: 'bridge_tiny', durationTicks: 99 },
      { kind: 'close_crossing', target: 'bridge_tiny', durationTicks: 1801 },
      { kind: 'cut_power', source: 'solar', pct: 9, durationTicks: 100 },
      { kind: 'cut_power', source: 'firm', pct: 101, durationTicks: 100 },
      { kind: 'cut_power', source: 'solar', pct: 50, durationTicks: 0 },
      { kind: 'slow_machine', target: 'mine_t', factor: 1, durationTicks: 100 },
      { kind: 'slow_machine', target: 'mine_t', factor: 5, durationTicks: 100 },
      { kind: 'slow_machine', target: 'mine_t', factor: 2, durationTicks: 0 },
      { kind: 'slow_loaded_units', factor: 1, durationTicks: 100 },
      { kind: 'slow_loaded_units', factor: 5, durationTicks: 100 },
      { kind: 'slow_loaded_units', factor: 2, durationTicks: 0 },
      { kind: 'add_units', count: 0 },
      { kind: 'add_units', count: 7 },
      { kind: 'add_units', count: 1.5 },
    ];
    for (const cmd of cases) {
      const state = createWorld(tinyScenario, 1);
      const before = hash(state);
      expect(applyCommand(tinyScenario, state, envelope('bad', cmd)), JSON.stringify(cmd)).toEqual({
        ok: false,
        reason: 'out_of_bounds',
      });
      expect(hash(state)).toBe(before);
    }
  });

  it('rejects cooldown between player commands, measured from the accepted tick', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 10;
    expect(applyCommand(tinyScenario, state, envelope('c1', { kind: 'add_units', count: 1 })).ok).toBe(true);

    state.tick = 10 + tinyScenario.limits.cooldownTicks - 1;
    const before = hash(state);
    expect(applyCommand(tinyScenario, state, envelope('c2', { kind: 'add_units', count: 1 }))).toEqual({
      ok: false,
      reason: 'cooldown',
    });
    expect(hash(state)).toBe(before);

    state.tick = 10 + tinyScenario.limits.cooldownTicks;
    expect(applyCommand(tinyScenario, state, envelope('c3', { kind: 'add_units', count: 1 })).ok).toBe(true);
  });

  it('does not apply the player cooldown to set_controller', () => {
    const state = createWorld(tinyScenario, 1);
    state.tick = 10;
    expect(applyCommand(tinyScenario, state, envelope('c1', { kind: 'add_units', count: 1 })).ok).toBe(true);
    const result = applyCommand(
      tinyScenario,
      state,
      envelope(
        'sys1',
        { kind: 'set_controller', controllerId: 'ctrl_a', candidateId: 'cand_1' },
        1,
      ),
    );
    expect(result.ok).toBe(true);
  });
});
