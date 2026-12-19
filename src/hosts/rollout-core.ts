import type {
  Assign,
  CompiledController,
  Controller,
  Decide,
  RolloutCommand,
  RolloutOutcome,
  Scenario,
  WorldState,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { runRollout, staticCheck } from '../search';
import {
  buildDispatchOptionsForUnit,
  observe,
  policyController,
  settingsFromResult,
} from '../sim';

export function evaluateRolloutCore(
  scenario: Scenario,
  snapshot: WorldState,
  controller: Controller,
  horizon: number,
  compile: (source: string) => CompiledController,
  commands?: RolloutCommand[],
): RolloutOutcome {
  const parsed = ControllerSchema.safeParse(controller);
  if (!parsed.success) return { ok: false, reason: 'invalid_controller' };

  let decide: Decide;
  let assign: Assign | undefined;
  if (parsed.data.kind === 'code') {
    const check = staticCheck(parsed.data.code);
    if (!check.ok) return { ok: false, reason: check.reason };
    try {
      const compiled = compile(parsed.data.code);
      decide = compiled.decide;
      assign = compiled.assign;
    } catch (error) {
      return { ok: false, reason: `compile: ${message(error)}` };
    }
  } else {
    decide = policyController(parsed.data.policy);
  }

  const smokeError = smokeTest(scenario, snapshot, decide, assign);
  if (smokeError !== null) {
    return { ok: false, reason: `smoke test: ${smokeError}` };
  }

  let assignCalls = 0;
  const countedAssign: Assign | undefined =
    assign === undefined
      ? undefined
      : (unit, options, obs) => {
          assignCalls += 1;
          return assign!(unit, options, obs);
        };
  const first = runRollout(scenario, snapshot, decide, horizon, commands, countedAssign);
  const firstAssignCalls = assignCalls;
  assignCalls = 0;
  const second = runRollout(scenario, snapshot, decide, horizon, commands, countedAssign);
  const secondAssignCalls = assignCalls;
  if (first.summary.finalHash !== second.summary.finalHash) {
    return {
      ok: false,
      reason: `determinism: final hashes differ (${first.summary.finalHash} vs ${second.summary.finalHash})`,
    };
  }

  const decideCalls = countDecideCalls(snapshot.tick, horizon);
  const totalCalls = decideCalls + Math.max(firstAssignCalls, secondAssignCalls);
  const worstFaults = Math.max(first.faults, second.faults);
  if (worstFaults > totalCalls * 0.02) {
    return {
      ok: false,
      reason: `fault budget: ${worstFaults}/${totalCalls} decide/assign calls failed (>2%)`,
    };
  }

  return { ok: true, summary: first.summary, faults: worstFaults };
}

function smokeTest(
  scenario: Scenario,
  snapshot: WorldState,
  decide: Decide,
  assign?: Assign,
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
  if (assign !== undefined) {
    for (let i = 0; i < snapshot.units.length; i++) {
      const unit = snapshot.units[i]!;
      if (unit.job !== null || unit.cargo !== null) continue;
      const at = unit.at;
      const node =
        at.kind === 'node'
          ? at.node
          : scenario.edges.find((edge) => edge.id === at.edge)?.to ?? '';
      if (node === '') continue;
      const eligible = buildDispatchOptionsForUnit(scenario, snapshot, unit);
      const unitArg = Object.freeze({ id: unit.id, node });
      const optionsArg = Object.freeze(
        eligible.map((entry) => Object.freeze({ ...entry.option })),
      );
      let result: unknown;
      try {
        result = assign(unitArg, optionsArg, obs);
      } catch (error) {
        return `assign unit ${unit.id}: ${message(error)}`;
      }
      if (result === null) continue;
      if (
        typeof result !== 'string' ||
        !eligible.some((entry) => entry.option.lane === result)
      ) {
        return `assign unit ${unit.id}: invalid lane`;
      }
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
