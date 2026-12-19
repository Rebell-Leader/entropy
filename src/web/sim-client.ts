import type { Effect, Scenario, SimHost, WorldState } from '../contracts';
import type { SimHostLog } from '../hosts';
import { LocalSimHost } from '../hosts/LocalSimHost';
import { WorkerSimHost } from '../hosts/WorkerSimHost';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../scenarios/split-river';
import { defaultSettings, hash } from '../sim';
import {
  defaultPolicyController,
  registerClientController,
} from './controller-registry';
import { expiredEffects } from './effects';
import { describeSettingsChange } from './settings-diff';
import { createChartTracker, type ChartTracker } from './live-chart';
import { appendRunLog, resetRunLog } from './run-log';
import { useUiStore, type SimSpeed } from './store';

export type EffectExpiredListener = (state: WorldState, expired: Effect[]) => void;

let host: SimHost | null = null;
const effectExpiredListeners: EffectExpiredListener[] = [];
let scenario: Scenario = splitRiverScenario;
let previous: WorldState | null = null;
let latest: WorldState | null = null;
let lastUpdateAt = 0;
let lastCheckpointTick = -1;
let lastActualCandidateId: string | null = null;
let unsubscribe: (() => void) | null = null;
let chartTracker: ChartTracker | null = null;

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
  const onHostLog = (record: SimHostLog): void => {
    if (record.type === 'controller.change') {
      const phrases = describeSettingsChange(record.before, record.after, scenario);
      appendRunLog({
        type: 'controller.change',
        tick: record.tick,
        before: record.before,
        after: record.after,
        phrases,
      });
      useUiStore.getState().applyRewriteChange(phrases, record.tick);
      return;
    }
    appendRunLog(record as unknown as { type: string; [key: string]: unknown });
  };
  const h: SimHost = useWorker
    ? new WorkerSimHost({ onLog: onHostLog })
    : new LocalSimHost({ onLog: onHostLog });
  const speed = options.speed ?? 1;
  h.setSpeed(speed);
  unsubscribe = h.onState((state) => {
    const previousState = latest;
    previous = latest;
    latest = state;
    lastUpdateAt = performance.now();
    useUiStore.getState().setTick(state.tick);
    useUiStore.getState().updateForecastActual(state.tick, state.exports);
    if (chartTracker !== null && chartTracker.recordState(state)) {
      useUiStore.getState().setChartData(chartTracker.snapshot());
    }
    appendCheckpointIfNeeded(state);
    if (previousState !== null) {
      const expired = expiredEffects(previousState, state);
      if (expired.length > 0) {
        const listeners = effectExpiredListeners.slice();
        for (let i = 0; i < listeners.length; i++) listeners[i]!(state, expired);
      }
    }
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
  const defaultController = defaultPolicyController(scenario);
  await h.register('default', defaultController);
  registerClientController('default', defaultController);
  latest = await h.snapshot();
  previous = latest;
  lastUpdateAt = performance.now();
  chartTracker = createChartTracker(latest);
  useUiStore.getState().setChartData(chartTracker.snapshot());
  useUiStore.getState().setTick(latest.tick);
  useUiStore.getState().setSpeed(speed);
  appendCheckpointIfNeeded(latest);
  host = h;
  return h;
}

export async function resetClientSim(): Promise<void> {
  const providerLabel = useUiStore.getState().providerLabel;
  const speed = useUiStore.getState().speed;
  stopClientSim();
  useUiStore.getState().setProviderLabel(providerLabel);
  await startClientSim({
    snapshot: buildSplitRiverWarmStart(1),
    speed,
  });
  useUiStore.getState().setProviderLabel(providerLabel);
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
  chartTracker = null;
  useUiStore.getState().reset();
}

export function recordChartCommand(tick: number): void {
  if (chartTracker === null) return;
  if (chartTracker.addMarker(tick, 'command')) {
    useUiStore.getState().setChartData(chartTracker.snapshot());
  }
}

export function recordChartCommit(tick: number): void {
  if (chartTracker === null) return;
  if (chartTracker.addMarker(tick, 'commit')) {
    useUiStore.getState().setChartData(chartTracker.snapshot());
  }
}

export function recordChartCommitForecast(
  tick: number,
  withoutChangeWindows: number[],
  withChangeWindows: number[],
): void {
  if (chartTracker === null) return;
  if (chartTracker.addCommitForecast(tick, withoutChangeWindows, withChangeWindows)) {
    useUiStore.getState().setChartData(chartTracker.snapshot());
  }
}

export function clearChartForecasts(): void {
  if (chartTracker === null) return;
  chartTracker.clearForecasts();
  useUiStore.getState().setChartData(chartTracker.snapshot());
}

export function onEffectExpired(listener: EffectExpiredListener): () => void {
  effectExpiredListeners.push(listener);
  return () => {
    const index = effectExpiredListeners.indexOf(listener);
    if (index >= 0) effectExpiredListeners.splice(index, 1);
  };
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
  const roundStatus = useUiStore.getState().roundStatus;
  if ((roundStatus === 'active' || roundStatus === 'preparing') && speed !== 1) return;
  useUiStore.getState().setSpeed(speed);
  host?.setSpeed(speed);
}

export function stepClientSim(): void {
  if (host !== null && 'step' in host && typeof host.step === 'function') {
    (host as LocalSimHost).step();
  }
}
