import type { CrossingId, MachineId } from './scenario';

export type PlayerCommand =
  | { kind: 'close_crossing'; target: CrossingId; durationTicks: number }
  | { kind: 'cut_power'; source: 'solar' | 'firm'; pct: number; durationTicks: number }
  | { kind: 'slow_machine'; target: MachineId; factor: number; durationTicks: number }
  | { kind: 'slow_loaded_units'; factor: number; durationTicks: number }
  | { kind: 'add_units'; count: number };

export type SystemCommand = { kind: 'set_controller'; controllerId: string; candidateId: string };

export interface Envelope {
  id: string;
  expectedRevision: number | null;
  cmd: PlayerCommand | SystemCommand;
}

export type CommandResult =
  | { ok: true; effectiveTick: number; revision: number }
  | {
      ok: false;
      reason: 'duplicate_id' | 'stale_revision' | 'invalid_target' | 'out_of_bounds' | 'cooldown';
    };

export interface PendingCommand {
  envelope: Envelope;
  effectiveTick: number;
}
