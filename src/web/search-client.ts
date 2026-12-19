import type {
  Provider,
  RolloutCommand,
  RolloutHost,
  Scenario,
  Settings,
  SimHost,
  WorldState,
} from '../contracts';
import { HttpProvider } from '../hosts/HttpProvider';
import { LocalRolloutHost } from '../hosts/LocalRolloutHost';
import { WorkerRolloutHost } from '../hosts/WorkerRolloutHost';
import {
  runSearchLoop,
  type SearchLogRecord,
  type SearchResult,
} from '../search';
import { registerClientController, resolveClientIncumbent } from './controller-registry';
import { congestionSource } from './fixtures';
import { FORECAST_HORIZON } from './interventions';
import { appendRunLog } from './run-log';
import {
  clearChartForecasts,
  getClientHost,
  getClientScenario,
  getSimState,
  recordChartCommit,
  recordChartCommitForecast,
} from './sim-client';
import { runRoundCounterfactual, runRoundReference } from './round';
import { settingsChangeSummary } from './settings-diff';
import { useUiStore } from './store';

export const SEARCH_HORIZON = FORECAST_HORIZON;
export const SEARCH_MAX_GENERATIONS = 5;
export const SEARCH_PROVIDER_CALLS = 3;
export const SEARCH_MUTATIONS = 8;

let activeAbort: AbortController | null = null;
let rolloutHost: WorkerRolloutHost | LocalRolloutHost | null = null;
let firstCommitInterventionId: string | null = null;

function getRolloutHost(): WorkerRolloutHost | LocalRolloutHost {
  if (rolloutHost !== null) return rolloutHost;
  const scenario = getClientScenario();
  rolloutHost =
    typeof Worker !== 'undefined'
      ? new WorkerRolloutHost(scenario)
      : new LocalRolloutHost(scenario);
  return rolloutHost;
}

export async function evaluateClientReference(
  scenario: Scenario,
  seed = 1,
): Promise<number[]> {
  return runRoundReference(getRolloutHost(), scenario, seed);
}

export async function evaluateClientCounterfactual(
  scenario: Scenario,
  commands: RolloutCommand[],
  seed = 1,
): Promise<number[]> {
  return runRoundCounterfactual(getRolloutHost(), scenario, commands, seed);
}

export interface RunClientSearchOptions {
  scenario: Scenario;
  simHost: SimHost;
  rolloutHost: RolloutHost;
  provider: Provider;
  signal?: AbortSignal;
  onLog?: (record: SearchLogRecord) => void;
}

export async function runClientSearch(options: RunClientSearchOptions): Promise<SearchResult> {
  const { scenario, simHost, rolloutHost, provider, signal } = options;
  firstCommitInterventionId = null;
  useUiStore.getState().beginSearch(performance.now(), true);
  clearChartForecasts();
  const live = await simHost.snapshot();
  const incumbent = resolveClientIncumbent(live.controllerId, scenario);
  const incumbentForecast = await rolloutHost.evaluate({
    snapshot: live,
    controller: incumbent,
    horizon: SEARCH_HORIZON,
  });
  if (incumbentForecast.ok) {
    const store = useUiStore.getState();
    store.setSearchState({
      status: 'searching',
      message: 'searching candidates…',
      candidates: store.candidates,
      incumbentExports: incumbentForecast.summary.exports,
    });
    store.setForecast(incumbentForecast.summary.exports);
  }
  let latestState: WorldState = live;
  const pendingDiffs: { candidateId: string; controllerId: string; before: Settings }[] = [];
  let unsubscribeState: (() => void) | null = null;
  const sameSettings = (a: Settings, b: Settings): boolean =>
    JSON.stringify(a) === JSON.stringify(b);
  const resolvePendingDiffs = (state: WorldState): void => {
    for (let i = pendingDiffs.length - 1; i >= 0; i--) {
      const pending = pendingDiffs[i]!;
      if (state.controllerId !== pending.controllerId) continue;
      // The new controller's first decide() runs on the next tick divisible by 10.
      if (state.tick % 10 !== 0 && sameSettings(state.settings, pending.before)) continue;
      const changes = settingsChangeSummary(pending.before, state.settings);
      const store = useUiStore.getState();
      store.updateCommitBannerChanges(pending.candidateId, changes);
      if (changes !== null) store.setCommitChanges({ candidateId: pending.candidateId, changes });
      pendingDiffs.splice(i, 1);
    }
    if (pendingDiffs.length === 0 && unsubscribeState !== null) {
      unsubscribeState();
      unsubscribeState = null;
    }
  };
  unsubscribeState = simHost.onState((state) => {
    latestState = state;
    resolvePendingDiffs(state);
  });
  let result: SearchResult;
  try {
    result = await runSearchLoop({
      scenario,
      simHost,
      rolloutHost,
      provider,
      heuristic: { kind: 'code', code: congestionSource },
      heuristicMode: 'reference',
      incumbent,
      horizon: SEARCH_HORIZON,
      maxGenerations: SEARCH_MAX_GENERATIONS,
      providerCalls: SEARCH_PROVIDER_CALLS,
      mutations: SEARCH_MUTATIONS,
      signal,
      onLog: (record) => {
        handleSearchLog(record);
        if (record.type === 'controller.commit') {
          pendingDiffs.push({
            candidateId: record.candidateId,
            controllerId: record.controllerId,
            before: latestState.settings,
          });
        }
        options.onLog?.(record);
      },
    });
  } finally {
    if (pendingDiffs.length === 0) {
      unsubscribeState?.();
      unsubscribeState = null;
    } else {
      // Keep listening until the committed controller's first decide() lands.
      const stop = unsubscribeState;
      setTimeout(() => {
        stop?.();
      }, 6000);
    }
  }
  if (!signal?.aborted) {
    resolvePendingDiffs(await simHost.snapshot());
    updateSearchResult(result);
  }
  return result;
}

function handleSearchLog(record: SearchLogRecord): void {
  if (record.type === 'controller.commit') {
    const store = useUiStore.getState();
    const now = performance.now();
    const acceptedAt = store.lastCommandAt ?? store.roundStartedAt ?? store.searchStartedAt ?? now;
    const timeToFixSeconds = Math.max(0, (now - acceptedAt) / 1000);
    let timeToFirstFixSeconds: number | undefined;
    let interventionId: string | undefined;
    if (
      store.roundStatus === 'active' &&
      store.roundSearchInterventionId !== null &&
      store.roundSearchInterventionId !== firstCommitInterventionId
    ) {
      const intervention = store.roundInterventions.find(
        (entry) => entry.id === store.roundSearchInterventionId,
      );
      if (intervention !== undefined) {
        timeToFirstFixSeconds = Math.max(0, (now - intervention.startedAt) / 1000);
        interventionId = intervention.id;
        firstCommitInterventionId = intervention.id;
      }
    }
    appendRunLog({
      ...(record as unknown as { type: string; [key: string]: unknown }),
      timeToFixSeconds,
      ...(timeToFirstFixSeconds !== undefined
        ? { timeToFirstFixSeconds, interventionId }
        : {}),
    });
    if (store.timeToFixSeconds === null) store.setTimeToFix(timeToFixSeconds);
    const candidate = store.candidates.find((entry) => entry.id === record.candidateId);
    if (candidate !== undefined) store.setLiveCandidate(candidate);
    store.showCommitBanner({
      candidateId: record.candidateId,
      origin: candidate?.origin ?? 'model',
      diagnosis: candidate?.diagnosis ?? null,
      providerLabel: store.providerLabel,
      committedAt: now,
      changes: null,
    });
    store.setForecast(record.forecastExports);
    store.recordCandidateForecast(record.candidateId, record.forecastExports);
    const currentExports = getSimState()?.exports ?? 0;
    store.setCommitForecast({
      candidateId: record.candidateId,
      forecastExports: record.forecastExports,
      startTick: record.tick,
      startExports: currentExports,
      horizon: SEARCH_HORIZON,
      actualExports: null,
    });
    const incumbentCandidate = store.candidates.find(
      (entry) => entry.origin === 'incumbent',
    );
    if (candidate?.rollout !== null && candidate?.rollout !== undefined &&
        incumbentCandidate?.rollout !== null && incumbentCandidate?.rollout !== undefined) {
      recordChartCommitForecast(
        record.tick,
        incumbentCandidate.rollout.exportsByWindow,
        candidate.rollout.exportsByWindow,
      );
    }
    recordChartCommit(record.tick);
    return;
  }
  if (
    record.type === 'search.generation' ||
    record.type === 'candidate' ||
    record.type === 'provider.error' ||
    record.type === 'reference.evaluated' ||
    record.type === 'controller.register' ||
    record.type === 'controller.commit_rejected'
  ) {
    appendRunLog(record as unknown as { type: string; [key: string]: unknown });
  }
  if (record.type === 'candidate') {
    useUiStore.getState().upsertCandidate(record.candidate);
  } else if (record.type === 'provider.error') {
    useUiStore.getState().setModelUnavailable(true);
  } else if (record.type === 'reference.evaluated') {
    useUiStore.getState().setHeuristicReference(record.exports);
  } else if (record.type === 'controller.register') {
    registerClientController(record.id, record.controller);
  }
}

export function providerFooterHint(providerLabel: string): string {
  return `factory runs live · provider: ${providerLabel}`;
}

export async function triggerClientSearch(): Promise<void> {
  const simHost = getClientHost();
  if (simHost === null) return;
  activeAbort?.abort();
  const abort = new AbortController();
  activeAbort = abort;
  const scenario = getClientScenario();

  try {
    await runClientSearch({
      scenario,
      simHost,
      rolloutHost: getRolloutHost(),
      provider: new HttpProvider({ baseUrl: '', id: 'http' }),
      signal: abort.signal,
    });
  } catch (error) {
    if (abort.signal.aborted) return;
    const store = useUiStore.getState();
    store.setSearchState({
      status: 'error',
      message: `search failed: ${error instanceof Error ? error.message : String(error)}`,
      candidates: store.candidates,
      incumbentExports: store.incumbentExports,
    });
  }
}

function updateSearchResult(result: SearchResult): void {
  const status =
    result.status === 'aborted'
      ? 'aborted'
      : result.status === 'commit_rejected'
        ? 'stopped'
        : result.status === 'stale'
          ? 'error'
          : 'done';
  const initialIncumbent = result.candidates.find(
    (candidate) => candidate.origin === 'incumbent',
  );
  const incumbentExports =
    initialIncumbent?.rollout?.exports ?? result.incumbent?.rollout?.exports ?? null;
  useUiStore.getState().setSearchState({
    status,
    message:
      result.status === 'committed'
        ? `committed ${result.commits.length} controller${result.commits.length === 1 ? '' : 's'}`
        : result.status === 'commit_rejected'
          ? `search stopped: commit rejected (${result.reason ?? 'unknown'})`
          : result.reason ?? result.status.replace('_', ' '),
    candidates: result.candidates,
    incumbentExports,
  });
  if (result.heuristicExports !== null) {
    useUiStore.getState().setHeuristicReference(result.heuristicExports);
  }
  const store = useUiStore.getState();
  const ids = new Set(result.candidates.map((candidate) => candidate.id));
  if (store.selectedCandidateId === null || !ids.has(store.selectedCandidateId)) {
    const preferred =
      result.best?.id ??
      result.candidates.find((candidate) => candidate.origin !== 'incumbent')?.id ??
      null;
    store.selectCandidate(preferred);
  }
  for (const commit of result.commits) {
    appendRunLog({
      type: 'command',
      tick: commit.tick,
      envelope: commit.envelope,
      result: commit.result,
    });
    store.recordCandidateForecast(commit.candidateId, commit.confirm.winner.exports);
    recordChartCommitForecast(
      commit.tick,
      commit.confirm.incumbent.exportsByWindow,
      commit.confirm.winner.exportsByWindow,
    );
  }
  if (result.commit !== null) {
    const live = result.candidates.find(
      (candidate) => candidate.id === result.commit!.candidateId,
    );
    if (live !== undefined) store.setLiveCandidate(live);
    store.setForecast(result.commit.confirm.winner.exports);
    store.setCommitForecast({
      candidateId: result.commit.candidateId,
      forecastExports: result.commit.confirm.winner.exports,
      startTick: result.commit.tick,
      startExports: result.commit.exportsAtCommit,
      horizon: result.commit.horizon,
      actualExports: null,
    });
  }
}

export async function refreshProviderLabel(): Promise<void> {
  try {
    const response = await fetch('/api/health');
    if (!response.ok) return;
    const body = (await response.json()) as { provider?: string };
    if (typeof body.provider === 'string') {
      useUiStore.getState().setProviderLabel(body.provider);
    }
  } catch {
    // Dev without server: keep fixture badge.
  }
}

export function disposeSearchClient(): void {
  activeAbort?.abort();
  activeAbort = null;
  rolloutHost?.dispose();
  rolloutHost = null;
}
