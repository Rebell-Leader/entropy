import type { Controller, Scenario } from '../contracts';
import { defaultSettings } from '../sim';

const controllers = new Map<string, Controller>();

export function registerClientController(id: string, controller: Controller): void {
  controllers.set(id, controller);
}

export function getClientController(id: string): Controller | null {
  return controllers.get(id) ?? null;
}

export function resetClientControllers(): void {
  controllers.clear();
}

export function defaultPolicyController(scenario: Scenario): Controller {
  return {
    kind: 'policy',
    policy: {
      v: 1,
      name: 'default',
      base: defaultSettings(scenario),
      rules: [],
    },
  };
}

export function resolveClientIncumbent(
  controllerId: string | null | undefined,
  scenario: Scenario,
): Controller {
  if (typeof controllerId === 'string' && controllerId.length > 0) {
    const controller = controllers.get(controllerId);
    if (controller !== undefined) return controller;
  }
  return defaultPolicyController(scenario);
}
