import type { Item } from './scenario';
import type { Settings } from './policy';
import type { PendingCommand } from './commands';

export interface WorldState {
  tick: number;
  revision: number;
  rng: number;
  machines: MachineState[];
  units: UnitState[];
  edgeLoad: number[];
  crossingOpen: boolean[];
  portBusyUntil: number[];
  battery: number;
  effects: Effect[];
  pending: PendingCommand[];
  seenCommandIds: string[];
  lastPlayerCommandTick: number;
  controllerId: string;
  settings: Settings;
  controllerFaults: number;
  exports: number;
  stats: Stats;
}

export interface Buffer {
  item: Item;
  stock: number;
  reserved: number;
}

export interface MachineState {
  enabled: boolean;
  cycle: number;
  status: 'running' | 'starved' | 'blocked' | 'unpowered' | 'disabled';
  in: Buffer[];
  out: Buffer[];
}

export interface UnitState {
  id: number;
  at: { kind: 'node'; node: string } | { kind: 'edge'; edge: string; t: number; tEnd: number };
  cargo: { item: Item; qty: number } | null;
  job: Job | null;
  wait: number;
}

export interface Job {
  lane: string;
  qty: number;
  phase: 'to_source' | 'loading' | 'to_dest' | 'unloading';
  path: string[];
  busyUntil: number;
}

export interface Effect {
  id: string;
  kind: string;
  target: string | null;
  value: number;
  untilTick: number;
}

export interface Stats {
  exportsByWindow: number[];
  minBattery: number;
  stalledUnitTicks: number;
  energyUsed: number;
  machineTicks: { running: number; starved: number; blocked: number; unpowered: number }[];
  laneTrips: number[];
  laneTripTicks: number[];
  crossingPeakQueue: number[];
}

export interface Physics {
  aetherite: { k: number; t0: number; sigma: number } | null;
}
