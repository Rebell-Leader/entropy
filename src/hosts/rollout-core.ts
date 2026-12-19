import type {
  Controller,
  Decide,
  RolloutCommand,
  RolloutOutcome,
  Scenario,
  WorldState,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { runRollout, staticCheck } from '../search';
import { observe, policyController, settingsFromResult } from '../sim';

export function evaluateRolloutCore(
  scenario: Scenario,
  snapshot: WorldState,
  controller: Controller,
  horizon: number,
  compile: (source: string) => Decide,
  commands?: RolloutCommand[],
): RolloutOutcome {
  const parsed = ControllerSchema.safeParse(controller);
  if (!parsed.success) return { ok: false, reason: 'invalid_controller' };

  let decide: Decide;
  if (parsed.data.kind === 'code') {
    const check = staticCheck(parsed.data.code);
    if (!check.ok) return { ok: false, reason: check.reason };
    try {
      decide = compile(parsed.data.code);
    } catch (error) {
      return { ok: false, reason: `compile: ${message(error)}` };
    }
  } else {
    decide = policyController(parsed.data.policy);
  }

  const smokeError = smokeTest(scenario, snapshot, decide);
  if (smokeError !== null) {
    return { ok: false, reason: `smoke test: ${smokeError}` };
  }

  const first = runRollout(scenario, snapshot, decide, horizon, commands);
  const second = runRollout(scenario, snapshot, decide, horizon, commands);
  if (first.summary.finalHash !== second.summary.finalHash) {
    return {
      ok: false,
      reason: `determinism: final hashes differ (${first.summary.finalHash} vs ${second.summary.finalHash})`,
    };
  }

  const decideCalls = countDecideCalls(snapshot.tick, horizon);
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
    if (settings === null) return `call ${call}: invalid settings`;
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
