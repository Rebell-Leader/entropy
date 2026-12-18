import type { Scenario, SimHost, WorldState } from '../contracts';
import { LocalSimHost } from '../hosts/LocalSimHost';
import { WorkerSimHost } from '../hosts/WorkerSimHost';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../scenarios/split-river';
import { defaultSettings, hash } from '../sim';
import { appendRunLog, resetRunLog } from './run-log';
import { useUiStore, type SimSpeed } from './store';

let host: SimHost | null = null;
let scenario: Scenario = splitRiverScenario;
let previous: WorldState | null = null;
let latest: WorldState | null = null;
let lastUpdateAt = 0;
let lastCheckpointTick = -1;
let lastActualCandidateId: string | null = null;
let unsubscribe: (() => void) | null = null;

function appendCheckpointIfNeeded(state: WorldState): void {
  if (state.tick % 100 !== 0 || state.tick === lastCheckpointTick) return;
  lastCheckpointTick = state.tick;
  appendRunLog({
    type: 'checkpoint',
    tick: state.tick,
    hash: hash(state),
    exports: state.exports,
  });
}

export interface StartClientSimOptions {
  snapshot?: WorldState;
  seed?: number;
  speed?: SimSpeed;
}

export async function startClientSim(options: StartClientSimOptions = {}): Promise<SimHost> {
  if (host !== null) return host;
  const seed = options.seed ?? 1;
  lastCheckpointTick = -1;
  lastActualCandidateId = null;
  resetRunLog(seed, useUiStore.getState().providerLabel);
  const useWorker = typeof Worker !== 'undefined';
  const h: SimHost = useWorker
    ? new WorkerSimHost({
        onLog: (record) =>
          appendRunLog(record as unknown as { type: string; [key: string]: unknown }),
      })
    : new LocalSimHost();
  const speed = options.speed ?? 1;
  h.setSpeed(speed);
  unsubscribe = h.onState((state) => {
    previous = latest;
    latest = state;
    lastUpdateAt = performance.now();
    useUiStore.getState().setTick(state.tick);
    useUiStore.getState().updateForecastActual(state.tick, state.exports);
    appendCheckpointIfNeeded(state);
    const forecast = useUiStore.getState().commitForecast;
    if (
      forecast !== null &&
      forecast.actualExports !== null &&
      lastActualCandidateId !== forecast.candidateId
    ) {
      lastActualCandidateId = forecast.candidateId;
      appendRunLog({
        type: 'forecast.actual',
        candidateId: forecast.candidateId,
        forecastExports: forecast.forecastExports,
        actualExports: forecast.actualExports,
      });
    }
  });
  const snapshot = options.snapshot ?? buildSplitRiverWarmStart(seed);
  await h.start({ scenarioId: scenario.id, seed, snapshot });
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
  appendCheckpointIfNeeded(latest);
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
  lastCheckpointTick = -1;
  lastActualCandidateId = null;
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
