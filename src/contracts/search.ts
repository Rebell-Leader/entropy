import type { CrossingId, LaneId, MachineId, SensorId } from './scenario';
import type { Controller } from './controller';

export interface RolloutSummary {
  exports: number;
  exportsByWindow: number[];
  minBatteryPct: number;
  stalledUnitTicks: number;
  energyPerExport: number;
  machines: {
    id: MachineId;
    runningPct: number;
    starvedPct: number;
    blockedPct: number;
    unpoweredPct: number;
  }[];
  lanes: { id: LaneId; trips: number; avgTripTicks: number }[];
  crossings: { id: CrossingId; peakQueue: number }[];
  finalHash: string;
}

export interface ModelCall {
  model: string;
  ttftMs: number;
  latencyMs: number;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
}

export interface Candidate {
  id: string;
  generation: number;
  origin: 'incumbent' | 'heuristic' | 'mutation' | 'model';
  parentId: string | null;
  controller: Controller;
  faults: number;
  status: 'pending' | 'invalid' | 'evaluated' | 'winner' | 'worse' | 'tie' | 'stale';
  invalidReason: string | null;
  rollout: RolloutSummary | null;
  diagnosis: string | null;
  expect: string | null;
  call: ModelCall | null;
}

export interface Briefing {
  scenarioId: string;
  tick: number;
  horizonTicks: number;
  activeEffects: { kind: string; target: string | null; remainingTicks: number }[];
  sensors: Record<SensorId, number>;
  referenceExports: number;
  incumbent: { controller: Controller; rollout: RolloutSummary };
  best: { controller: Controller; rollout: RolloutSummary } | null;
  rejected: { name: string; reason: string }[];
}

export interface Proposal {
  code: string;
  diagnosis: string;
  expect: string;
}

export interface ProposeUsage {
  prompt: number;
  cached: number;
  completion: number;
}

export interface ProposeResult {
  proposals: Proposal[];
  provider: string;
  model: string;
  ttftMs: number;
  latencyMs: number;
  usage: ProposeUsage;
}

export interface Provider {
  id: string;
  propose(briefing: Briefing, n: number, signal: AbortSignal): Promise<ProposeResult>;
}
