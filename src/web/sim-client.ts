import type { Scenario, WorldState } from '../contracts';
import { LocalSimHost } from '../hosts/LocalSimHost';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../scenarios/split-river';
import { useUiStore, type SimSpeed } from './store';

let host: LocalSimHost | null = null;
let scenario: Scenario = splitRiverScenario;
let latest: WorldState | null = null;
let unsubscribe: (() => void) | null = null;

export interface StartClientSimOptions {
  snapshot?: WorldState;
  seed?: number;
  speed?: SimSpeed;
}

export async function startClientSim(options: StartClientSimOptions = {}): Promise<LocalSimHost> {
  if (host !== null) return host;
  const h = new LocalSimHost();
  const speed = options.speed ?? 1;
  h.setSpeed(speed);
  unsubscribe = h.onState((state) => {
    latest = state;
    useUiStore.getState().setTick(state.tick);
  });
  const snapshot = options.snapshot ?? buildSplitRiverWarmStart(options.seed ?? 1);
  await h.start({ scenarioId: scenario.id, seed: options.seed ?? 1, snapshot });
  latest = await h.snapshot();
  useUiStore.getState().setTick(latest.tick);
  useUiStore.getState().setSpeed(speed);
  host = h;
  return h;
}

export function stopClientSim(): void {
  if (unsubscribe !== null) {
    unsubscribe();
    unsubscribe = null;
  }
  if (host !== null) {
    host.dispose();
    host = null;
  }
  latest = null;
  useUiStore.getState().reset();
}

export function getSimState(): WorldState | null {
  return latest;
}

export function getClientScenario(): Scenario {
  return scenario;
}

export function getClientHost(): LocalSimHost | null {
  return host;
}

export function setClientSpeed(speed: SimSpeed): void {
  useUiStore.getState().setSpeed(speed);
  host?.setSpeed(speed);
}

export function stepClientSim(): void {
  host?.step();
}
