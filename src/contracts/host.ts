import type { Controller } from './controller';
import type { Envelope, CommandResult } from './commands';
import type { WorldState } from './world';
import type { RolloutSummary } from './search';

export interface SimHost {
  start(init: { scenarioId: string; seed: number; snapshot: WorldState | null }): Promise<void>;
  register(id: string, controller: Controller): Promise<{ ok: boolean; reason: string | null }>;
  command(env: Envelope): Promise<CommandResult>;
  onState(cb: (s: WorldState) => void): () => void;
  snapshot(): Promise<WorldState>;
  setSpeed(x: 0 | 1 | 2 | 4): void;
  dispose(): void;
}

export interface RolloutHost {
  evaluate(req: {
    snapshot: WorldState;
    controller: Controller;
    horizon: number;
  }): Promise<RolloutOutcome>;
  dispose(): void;
}

export type RolloutOutcome =
  | { ok: true; summary: RolloutSummary; faults: number }
  | { ok: false; reason: string };
