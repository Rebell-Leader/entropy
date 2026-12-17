import type { Decide, Physics, Scenario, WorldState } from '../contracts';

/**
 * Tick skeleton for WP1 step 3. The signature is final (docs/08 §3):
 * `tick(scenario, state, physics, decide)`.
 *
 * This is the no-op tick the step-3 acceptance tests run: it only advances the
 * clock. Tick steps 1–9 of docs/04 §4 are filled in by WP1 steps 4–6, one
 * function per step, in the documented order.
 */
export function tick(
  _scenario: Scenario,
  state: WorldState,
  _physics: Physics,
  _decide: Decide,
): void {
  state.tick += 1;
}
