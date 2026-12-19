import { parentPort, workerData } from 'node:worker_threads';
import type {
  Controller,
  RolloutCommand,
  Scenario,
  WorldState,
} from '../contracts';
import { compileController } from './compile';
import { evaluateRolloutCore } from './rollout-core';

interface WorkerRequest {
  scenario: Scenario;
  snapshot: WorldState;
  controller: Controller;
  horizon: number;
  commands?: RolloutCommand[];
}

const request = workerData as WorkerRequest;
const port = parentPort;

if (port === null) {
  throw new Error('NodeRolloutHost.worker requires a parent port');
}

port.postMessage({ type: 'started' });

try {
  port.postMessage(
    evaluateRolloutCore(
      request.scenario,
      request.snapshot,
      request.controller,
      request.horizon,
      compileController,
      request.commands,
    ),
  );
} catch (error) {
  port.postMessage({
    ok: false,
    reason: `worker: ${error instanceof Error ? error.message : String(error)}`,
  });
}
