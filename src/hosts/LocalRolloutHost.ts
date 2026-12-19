import type {
  Controller,
  RolloutCommand,
  RolloutHost,
  RolloutOutcome,
  Scenario,
  WorldState,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { getScenario } from '../scenarios';
import { runRollout } from '../search';
import { policyController } from '../sim';

/**
 * Same-thread stateless rollout host (docs/08 §4). Runs policy controllers
 * only; generated code is never compiled here (that is NodeRolloutHost /
 * WorkerRolloutHost).
 */
export class LocalRolloutHost implements RolloutHost {
  private scenario: Scenario | null;

  constructor(scenario: Scenario | string) {
    if (typeof scenario === 'string') {
      const found = getScenario(scenario);
      if (found === null) throw new Error(`unknown scenario: ${scenario}`);
      this.scenario = found;
    } else {
      this.scenario = scenario;
    }
  }

  async evaluate(req: {
    snapshot: WorldState;
    controller: Controller;
    horizon: number;
    commands?: RolloutCommand[];
  }): Promise<RolloutOutcome> {
    if (this.scenario === null) return { ok: false, reason: 'disposed' };
    if (!Number.isInteger(req.horizon) || req.horizon <= 0) {
      return { ok: false, reason: 'invalid_horizon' };
    }
    const parsed = ControllerSchema.safeParse(req.controller);
    if (!parsed.success) return { ok: false, reason: 'invalid_controller' };
    if (parsed.data.kind === 'code') {
      return { ok: false, reason: 'code_not_supported' };
    }

    const decide = policyController(parsed.data.policy);
    const run = runRollout(
      this.scenario,
      req.snapshot,
      decide,
      req.horizon,
      req.commands,
    );
    return { ok: true, summary: run.summary, faults: run.faults };
  }

  dispose(): void {
    this.scenario = null;
  }
}
