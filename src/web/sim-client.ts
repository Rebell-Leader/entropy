import type { Scenario, SimHost, WorldState } from '../contracts';
import { LocalSimHost } from '../hosts/LocalSimHost';
import { WorkerSimHost } from '../hosts/WorkerSimHost';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../scenarios/split-river';
import { defaultSettings } from '../sim';
import { useUiStore, type SimSpeed } from './store';

let host: SimHost | null = null;
let scenario: Scenario = splitRiverScenario;
let previous: WorldState | null = null;
let latest: WorldState | null = null;
let lastUpdateAt = 0;
let unsubscribe: (() => void) | null = null;

export interface StartClientSimOptions {
  snapshot?: WorldState;
  seed?: number;
  speed?: SimSpeed;
}

export async function startClientSim(options: StartClientSimOptions = {}): Promise<SimHost> {
  if (host !== null) return host;
  const useWorker = typeof Worker !== 'undefined';
  const h: SimHost = useWorker ? new WorkerSimHost() : new LocalSimHost();
  const speed = options.speed ?? 1;
  h.setSpeed(speed);
  unsubscribe = h.onState((state) => {
    previous = latest;
    latest = state;
    lastUpdateAt = performance.now();
    useUiStore.getState().setTick(state.tick);
    useUiStore.getState().updateForecastActual(state.tick, state.exports);
  });
  const snapshot = options.snapshot ?? buildSplitRiverWarmStart(options.seed ?? 1);
  await h.start({ scenarioId: scenario.id, seed: options.seed ?? 1, snapshot });
  await h.register('default', {
    kind: 'policy',
    policy: {
      v: 1,
      name: 'default',
      base: defaultSettings(scenario),
      rules: [],
    },
  });
  latest = await h.snapshot();
  previous = latest;
  lastUpdateAt = performance.now();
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
  previous = null;
  latest = null;
  lastUpdateAt = 0;
  useUiStore.getState().reset();
}

export function getSimState(): WorldState | null {
  return latest;
}

export function getSimInterpolation(): {
  previous: WorldState | null;
  latest: WorldState | null;
  alpha: number;
} {
  if (latest === null) return { previous: null, latest: null, alpha: 1 };
  const elapsed = performance.now() - lastUpdateAt;
  const alpha = Math.min(1, Math.max(0, elapsed / 100));
  return { previous: previous ?? latest, latest, alpha };
}

export function getClientScenario(): Scenario {
  return scenario;
}

export function getClientHost(): SimHost | null {
  return host;
}

export function setClientSpeed(speed: SimSpeed): void {
  useUiStore.getState().setSpeed(speed);
  host?.setSpeed(speed);
}

export function stepClientSim(): void {
  if (host !== null && 'step' in host && typeof host.step === 'function') {
    (host as LocalSimHost).step();
  }
}
