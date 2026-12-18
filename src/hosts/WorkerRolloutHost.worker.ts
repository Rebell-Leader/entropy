import type { Controller, RolloutOutcome, Scenario, WorldState } from '../contracts';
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
    );
  } catch (error) {
    outcome = {
      ok: false,
      reason: `worker: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  scope.postMessage({ id: request.id, outcome });
};
