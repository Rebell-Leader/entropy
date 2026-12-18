import type { Controller } from '../contracts';
import { HttpProvider } from '../hosts/HttpProvider';
import { LocalRolloutHost } from '../hosts/LocalRolloutHost';
import { WorkerRolloutHost } from '../hosts/WorkerRolloutHost';
import { runSearchLoop, type SearchResult } from '../search';
import { defaultSettings } from '../sim';
import { congestionSource } from './fixtures';
import { appendRunLog } from './run-log';
import { getClientHost, getClientScenario } from './sim-client';
import { useUiStore } from './store';

const SEARCH_HORIZON = 2400;
let activeAbort: AbortController | null = null;
let rolloutHost: WorkerRolloutHost | LocalRolloutHost | null = null;

function getRolloutHost(): WorkerRolloutHost | LocalRolloutHost {
  if (rolloutHost !== null) return rolloutHost;
  const scenario = getClientScenario();
  rolloutHost =
    typeof Worker !== 'undefined'
      ? new WorkerRolloutHost(scenario)
      : new LocalRolloutHost(scenario);
  return rolloutHost;
}

function defaultIncumbent(scenario: ReturnType<typeof getClientScenario>): Controller {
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

export async function triggerClientSearch(): Promise<void> {
  const simHost = getClientHost();
  if (simHost === null) return;
  activeAbort?.abort();
  const abort = new AbortController();
  activeAbort = abort;
  const scenario = getClientScenario();
  useUiStore.getState().setSearchState({
    status: 'searching',
    message: 'searching candidates…',
    candidates: useUiStore.getState().candidates,
    incumbentExports: useUiStore.getState().incumbentExports,
  });

  try {
    const result = await runSearchLoop({
      scenario,
      simHost,
      rolloutHost: getRolloutHost(),
      provider: new HttpProvider({ baseUrl: '', id: 'http' }),
      heuristic: { kind: 'code', code: congestionSource },
      incumbent: defaultIncumbent(scenario),
      horizon: SEARCH_HORIZON,
      maxGenerations: 3,
      providerCalls: 3,
      mutations: 8,
      signal: abort.signal,
      onLog: (record) => {
        if (
          record.type === 'search.generation' ||
          record.type === 'candidate' ||
          record.type === 'controller.register' ||
          record.type === 'controller.commit' ||
          record.type === 'controller.commit_rejected'
        ) {
          appendRunLog(record as unknown as { type: string; [key: string]: unknown });
        }
        if (record.type === 'controller.commit') {
          const store = useUiStore.getState();
          if (store.timeToFixSeconds === null) {
            const acceptedAt = store.lastCommandAt ?? performance.now();
            store.setTimeToFix(Math.max(0, (performance.now() - acceptedAt) / 1000));
          }
        }
      },
    });
    if (abort.signal.aborted) return;
    updateSearchResult(result);
  } catch (error) {
    if (abort.signal.aborted) return;
    useUiStore.getState().setSearchState({
      status: 'error',
      message: `search failed: ${error instanceof Error ? error.message : String(error)}`,
      candidates: useUiStore.getState().candidates,
      incumbentExports: useUiStore.getState().incumbentExports,
    });
  }
}

function updateSearchResult(result: SearchResult): void {
  const status =
    result.status === 'aborted'
      ? 'aborted'
      : result.status === 'commit_rejected' || result.status === 'stale'
        ? 'error'
        : 'done';
  const incumbentExports = result.incumbent?.rollout?.exports ?? null;
  useUiStore.getState().setSearchState({
    status,
    message:
      result.status === 'committed'
        ? `committed ${result.commits.length} controller${result.commits.length === 1 ? '' : 's'}`
        : result.reason ?? result.status.replace('_', ' '),
    candidates: result.candidates,
    incumbentExports,
  });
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
  }
  if (result.commit !== null) {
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
