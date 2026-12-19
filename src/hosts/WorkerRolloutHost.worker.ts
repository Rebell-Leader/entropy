import type {
  Controller,
  RolloutCommand,
  RolloutOutcome,
  Scenario,
  WorldState,
} from '../contracts';
import { compileController } from './compile';
import { evaluateRolloutCore } from './rollout-core';

interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

interface Request {
  id: number;
  scenario: Scenario;
  snapshot: WorldState;
  controller: Controller;
  horizon: number;
  commands?: RolloutCommand[];
}

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const request = event.data as Request;
  let outcome: RolloutOutcome;
  try {
    outcome = evaluateRolloutCore(
      request.scenario,
      request.snapshot,
      request.controller,
      request.horizon,
      compileController,
      request.commands,
    );
  } catch (error) {
    outcome = {
      ok: false,
      reason: `worker: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  scope.postMessage({ id: request.id, outcome });
};
