import { parentPort, workerData } from 'node:worker_threads';
import type {
  Controller,
  Decide,
  RolloutSummary,
  Scenario,
  WorldState,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { runRollout, staticCheck } from '../search';
import { observe, policyController, settingsFromResult } from '../sim';
import { compileController } from './compile';

interface WorkerRequest {
  scenario: Scenario;
  snapshot: WorldState;
  controller: Controller;
  horizon: number;
}

type WorkerResponse =
  | { ok: true; summary: RolloutSummary; faults: number }
  | { ok: false; reason: string };

const request = workerData as WorkerRequest;
const port = parentPort;

if (port === null) {
  throw new Error('NodeRolloutHost.worker requires a parent port');
}

try {
  port.postMessage(evaluateRequest(request));
} catch (error) {
  port.postMessage({ ok: false, reason: `worker: ${message(error)}` });
}

function evaluateRequest(req: WorkerRequest): WorkerResponse {
  const parsed = ControllerSchema.safeParse(req.controller);
  if (!parsed.success) return { ok: false, reason: 'invalid_controller' };

  let decide: Decide;
  if (parsed.data.kind === 'code') {
    const check = staticCheck(parsed.data.code);
    if (!check.ok) {
      return { ok: false, reason: `static check: ${check.reason}` };
    }
    try {
      decide = compileController(parsed.data.code);
    } catch (error) {
      return { ok: false, reason: `compile: ${message(error)}` };
    }
  } else {
    decide = policyController(parsed.data.policy);
  }

  const smokeError = smokeTest(req.scenario, req.snapshot, decide);
  if (smokeError !== null) {
    return { ok: false, reason: `smoke test: ${smokeError}` };
  }

  // X6: one compiled decide instance, two rollouts from fresh forks of the
  // same snapshot. Hidden state changes the second hash and is rejected.
  const first = runRollout(req.scenario, req.snapshot, decide, req.horizon);
  const second = runRollout(req.scenario, req.snapshot, decide, req.horizon);
  if (first.summary.finalHash !== second.summary.finalHash) {
    return {
      ok: false,
      reason: `determinism: final hashes differ (${first.summary.finalHash} vs ${second.summary.finalHash})`,
    };
  }

  const decideCalls = countDecideCalls(req.snapshot.tick, req.horizon);
  const worstFaults = Math.max(first.faults, second.faults);
  if (worstFaults > decideCalls * 0.02) {
    return {
      ok: false,
      reason: `fault budget: ${worstFaults}/${decideCalls} decide calls failed (>2%)`,
    };
  }

  return { ok: true, summary: first.summary, faults: worstFaults };
}

function smokeTest(
  scenario: Scenario,
  snapshot: WorldState,
  decide: Decide,
): string | null {
  const obs = observe(scenario, snapshot);
  for (let call = 1; call <= 20; call++) {
    let result: unknown;
    try {
      result = decide(obs);
    } catch (error) {
      return `call ${call}: ${message(error)}`;
    }
    const settings = settingsFromResult(scenario, snapshot.units.length, result);
    if (settings === null) {
      return `call ${call}: invalid settings`;
    }
  }
  return null;
}

function countDecideCalls(startTick: number, horizon: number): number {
  let calls = 0;
  for (let t = 0; t < horizon; t++) {
    if ((startTick + t) % 10 === 0) calls += 1;
  }
  return calls;
}

function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
