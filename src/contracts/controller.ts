import type { CrossingId, LaneId, MachineId } from './scenario';
import type { Policy, Settings } from './policy';

export interface Obs {
  tick: number;
  isDay: boolean;
  ticksToDusk: number;
  ticksToDawn: number;
  batteryPct: number;
  fleet: number;
  idleUnits: number;
  crossings: Record<CrossingId, { open: boolean; queue: number; reopensIn: number }>;
  machines: Record<
    MachineId,
    { status: string; enabled: boolean; in: Record<string, number>; out: Record<string, number> }
  >;
  lanes: Record<LaneId, { units: number; ready: number; travelTicks: number }>;
  effects: { kind: string; target: string | null; remainingTicks: number }[];
  last: Settings;
}

export type Controller = { kind: 'policy'; policy: Policy } | { kind: 'code'; code: string };

export type Decide = (obs: Obs) => unknown;
