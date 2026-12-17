import type {
  CommandResult,
  Envelope,
  PlayerCommand,
  Scenario,
  SystemCommand,
  WorldState,
} from '../contracts';
import { findMachineIndex } from './lookup';

type RejectReason = Extract<CommandResult, { ok: false }>['reason'];

/**
 * Validate a command envelope and queue it for the next tick (docs/04 §7).
 * Accepted player commands bump `revision`; `set_controller` needs a matching
 * `expectedRevision` and leaves `revision` unchanged. A rejected command
 * leaves the world untouched.
 */
export function applyCommand(
  scenario: Scenario,
  state: WorldState,
  envelope: Envelope,
): CommandResult {
  if (typeof envelope.id !== 'string' || envelope.id.length === 0) {
    return reject('invalid_target');
  }
  if (state.seenCommandIds.indexOf(envelope.id) >= 0) return reject('duplicate_id');

  const cmd = envelope.cmd;
  if (cmd === null || typeof cmd !== 'object') return reject('invalid_target');

  if (cmd.kind === 'set_controller') {
    if (
      envelope.expectedRevision === null ||
      !isInt(envelope.expectedRevision) ||
      envelope.expectedRevision !== state.revision
    ) {
      return reject('stale_revision');
    }
    const invalid = validateSystemCommand(cmd);
    if (invalid !== null) return reject(invalid);
    return accept(state, envelope, false);
  }

  if (
    envelope.expectedRevision !== null &&
    (!isInt(envelope.expectedRevision) || envelope.expectedRevision !== state.revision)
  ) {
    return reject('stale_revision');
  }

  const invalid = validatePlayerCommand(scenario, cmd);
  if (invalid !== null) return reject(invalid);

  if (
    state.lastPlayerCommandTick >= 0 &&
    state.tick - state.lastPlayerCommandTick < scenario.limits.cooldownTicks
  ) {
    return reject('cooldown');
  }

  return accept(state, envelope, true);
}

function reject(reason: RejectReason): CommandResult {
  return { ok: false, reason };
}

function accept(state: WorldState, envelope: Envelope, player: boolean): CommandResult {
  const effectiveTick = state.tick + 1;
  state.pending.push({ envelope: structuredClone(envelope), effectiveTick });
  state.seenCommandIds.push(envelope.id);
  if (player) {
    state.revision += 1;
    state.lastPlayerCommandTick = state.tick;
  }
  return { ok: true, effectiveTick, revision: state.revision };
}

function validateSystemCommand(cmd: SystemCommand): RejectReason | null {
  if (typeof cmd.controllerId !== 'string' || cmd.controllerId.length === 0) return 'invalid_target';
  if (typeof cmd.candidateId !== 'string' || cmd.candidateId.length === 0) return 'invalid_target';
  return null;
}

function validatePlayerCommand(scenario: Scenario, cmd: PlayerCommand): RejectReason | null {
  switch (cmd.kind) {
    case 'close_crossing':
      if (!isInt(cmd.durationTicks) || cmd.durationTicks < 100 || cmd.durationTicks > 1800) {
        return 'out_of_bounds';
      }
      if (!hasCrossing(scenario, cmd.target)) return 'invalid_target';
      return null;
    case 'cut_power':
      if (cmd.source !== 'solar' && cmd.source !== 'firm') return 'invalid_target';
      if (!isInt(cmd.durationTicks) || cmd.durationTicks < 1) return 'out_of_bounds';
      if (!isInt(cmd.pct) || cmd.pct < 10 || cmd.pct > 100) return 'out_of_bounds';
      return null;
    case 'slow_machine':
      if (!hasMachine(scenario, cmd.target)) return 'invalid_target';
      if (!isInt(cmd.factor) || cmd.factor < 2 || cmd.factor > 4) return 'out_of_bounds';
      if (!isInt(cmd.durationTicks) || cmd.durationTicks < 1) return 'out_of_bounds';
      return null;
    case 'slow_loaded_units':
      if (!isInt(cmd.factor) || cmd.factor < 2 || cmd.factor > 4) return 'out_of_bounds';
      if (!isInt(cmd.durationTicks) || cmd.durationTicks < 1) return 'out_of_bounds';
      return null;
    case 'add_units':
      if (!isInt(cmd.count) || cmd.count < 1 || cmd.count > 6) return 'out_of_bounds';
      return null;
    default:
      return 'invalid_target';
  }
}

function hasCrossing(scenario: Scenario, id: string): boolean {
  for (let i = 0; i < scenario.crossings.length; i++) {
    if (scenario.crossings[i]!.id === id) return true;
  }
  return false;
}

function hasMachine(scenario: Scenario, id: string): boolean {
  return findMachineIndex(scenario, id) >= 0;
}

function isInt(value: number): boolean {
  return typeof value === 'number' && Number.isInteger(value);
}
