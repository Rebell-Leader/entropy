import type { CrossingId, LaneId, MachineId, SensorId } from './scenario';

export interface Settings {
  lanes: { lane: LaneId; weight: number; minUnits: number }[];
  powerOrder: MachineId[];
  backup: { enabled: boolean; minBatteryPct: number };
  routing: 'shortest' | 'least_congested';
  avoid: CrossingId[];
}

export interface Cond {
  sensor: SensorId;
  op: '<' | '<=' | '>' | '>=' | '==';
  value: number;
}

export interface Rule {
  note: string;
  when: Cond[];
  set: Partial<Settings>;
}

export interface Policy {
  v: 1;
  name: string;
  base: Settings;
  rules: Rule[];
}
