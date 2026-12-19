import { create } from 'zustand';
import type { Candidate, PlayerCommand } from '../contracts';
import type { SelectedEntity } from './interventions';
import type { ChartData, ChartForecast, ChartMarker, ChartSample } from './live-chart';
import type { RewriteTriggerKind } from './rewrite-copy';
import type { RoundSummary } from './round';

export type RoundStatus = 'idle' | 'preparing' | 'active' | 'ended';

export interface RoundIntervention {
  id: string;
  tick: number;
  effectiveTick: number;
  label: string;
  command: PlayerCommand;
  startedAt: number;
}

export type SimSpeed = 0 | 1 | 2 | 4;
export type SearchStatus = 'idle' | 'searching' | 'done' | 'aborted' | 'stopped' | 'error';
export type ReplayStatus = 'idle' | 'replaying' | 'ok' | 'failed';
export const COMMIT_BANNER_MS = 8000;

export interface CommitBanner {
  candidateId: string;
  origin: string;
  diagnosis: string | null;
  providerLabel: string;
  committedAt: number;
  changes: string | null;
  rewriteNumber?: number;
  secondsAfterMove?: number;
  triggerKind?: RewriteTriggerKind;
  crossingName?: string;
  phrases?: string[];
}

export interface PendingRewrite {
  number: number;
  candidateId: string;
  controllerId: string;
  origin: string;
  diagnosis: string | null;
  providerLabel: string;
  committedAt: number;
  secondsAfterMove: number;
  triggerKind?: RewriteTriggerKind;
  crossingName?: string;
  tick: number;
}

export interface RewriteEntry {
  number: number;
  candidateId: string;
  controllerId: string;
  secondsAfterMove: number;
  triggerKind?: RewriteTriggerKind;
  crossingName?: string;
  phrases: string[];
  committedAt: number;
  tick: number;
}

export interface CommitChanges {
  candidateId: string;
  changes: string;
}

export interface ForecastPreview {
  label: string;
  command: PlayerCommand;
  baselineExports: number;
  previewExports: number;
  horizon: number;
}

export interface CommitForecast {
  candidateId: string;
  forecastExports: number;
  startTick: number;
  startExports: number;
  horizon: number;
  actualExports: number | null;
}

interface UiState {
  tick: number;
  speed: SimSpeed;
  providerLabel: string;
  lowDetail: boolean;
  modelUnavailable: boolean;
  selectedEntity: SelectedEntity;
  forecast: number | null;
  forecastHorizon: number;
  preview: ForecastPreview | null;
  message: string | null;
  searchStatus: SearchStatus;
  searchMessage: string | null;
  searchStartedAt: number | null;
  referenceMode: boolean;
  heuristicReferenceExports: number | null;
  candidates: Candidate[];
  candidateForecasts: Record<string, number>;
  liveCandidate: Candidate | null;
  incumbentExports: number | null;
  selectedCandidateId: string | null;
  lastCommandAt: number | null;
  timeToFixSeconds: number | null;
  commitForecast: CommitForecast | null;
  chartSamples: ChartSample[];
  chartMarkers: ChartMarker[];
  chartForecasts: ChartForecast[];
  referenceExportsPerMinute: number | null;
  commitBanner: CommitBanner | null;
  commitChanges: CommitChanges | null;
  rewrites: RewriteEntry[];
  pendingRewrites: PendingRewrite[];
  candidateChanges: Record<string, string[]>;
  runLogCount: number;
  replayStatus: ReplayStatus;
  replayMessage: string | null;
  roundStatus: RoundStatus;
  roundStartTick: number | null;
  roundEndTick: number | null;
  roundReferenceByWindow: number[] | null;
  roundUnchangedByWindow: number[] | null;
  roundInterventions: RoundIntervention[];
  roundSummary: RoundSummary | null;
  roundStartedAt: number | null;
  roundSearchInterventionId: string | null;
  setTick: (tick: number) => void;
  setSpeed: (speed: SimSpeed) => void;
  setProviderLabel: (label: string) => void;
  setLowDetail: (lowDetail: boolean) => void;
  setModelUnavailable: (modelUnavailable: boolean) => void;
  selectEntity: (entity: SelectedEntity) => void;
  setForecast: (exports: number | null) => void;
  setPreview: (preview: ForecastPreview | null) => void;
  setMessage: (message: string | null) => void;
  setSearchState: (state: {
    status: SearchStatus;
    message: string | null;
    candidates: Candidate[];
    incumbentExports: number | null;
  }) => void;
  beginSearch: (at: number, referenceMode: boolean) => void;
  upsertCandidate: (candidate: Candidate) => void;
  recordCandidateForecast: (candidateId: string, forecastExports: number) => void;
  setLiveCandidate: (candidate: Candidate | null) => void;
  setHeuristicReference: (exports: number | null) => void;
  selectCandidate: (id: string | null) => void;
  markCommandAccepted: (at: number) => void;
  setTimeToFix: (seconds: number) => void;
  setCommitForecast: (forecast: CommitForecast | null) => void;
  updateForecastActual: (tick: number, exports: number) => void;
  setChartData: (data: ChartData) => void;
  showCommitBanner: (banner: CommitBanner) => void;
  updateCommitBannerChanges: (candidateId: string, changes: string | null) => void;
  clearCommitBanner: () => void;
  setCommitChanges: (commitChanges: CommitChanges | null) => void;
  queueRewrite: (pending: Omit<PendingRewrite, 'number'>) => void;
  applyRewriteChange: (phrases: string[], tick: number) => void;
  setRunLogCount: (count: number) => void;
  setReplayState: (status: ReplayStatus, message: string | null) => void;
  beginRound: () => void;
  activateRound: (info: {
    startTick: number;
    endTick: number;
    referenceByWindow: number[];
    startedAt: number;
  }) => void;
  recordRoundIntervention: (intervention: RoundIntervention) => void;
  setRoundUnchangedByWindow: (windows: number[] | null) => void;
  setRoundSearchInterventionId: (id: string | null) => void;
  finishRound: (summary: RoundSummary) => void;
  reset: () => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  tick: 0,
  speed: 1,
  providerLabel: 'fixture',
  lowDetail: false,
  modelUnavailable: false,
  selectedEntity: { kind: 'crossing', id: 'bridge_central' },
  forecast: null,
  forecastHorizon: 2400,
  preview: null,
  message: null,
  searchStatus: 'idle',
  searchMessage: null,
  searchStartedAt: null,
  referenceMode: false,
  heuristicReferenceExports: null,
  candidates: [],
  candidateForecasts: {},
  liveCandidate: null,
  incumbentExports: null,
  selectedCandidateId: null,
  lastCommandAt: null,
  timeToFixSeconds: null,
  commitForecast: null,
  chartSamples: [],
  chartMarkers: [],
  chartForecasts: [],
  referenceExportsPerMinute: null,
  commitBanner: null,
  commitChanges: null,
  rewrites: [],
  pendingRewrites: [],
  candidateChanges: {},
  runLogCount: 0,
  replayStatus: 'idle',
  replayMessage: null,
  roundStatus: 'idle',
  roundStartTick: null,
  roundEndTick: null,
  roundReferenceByWindow: null,
  roundUnchangedByWindow: null,
  roundInterventions: [],
  roundSummary: null,
  roundStartedAt: null,
  roundSearchInterventionId: null,
  setTick: (tick) => set({ tick }),
  setSpeed: (speed) => set({ speed }),
  setProviderLabel: (providerLabel) => set({ providerLabel }),
  setLowDetail: (lowDetail) => set({ lowDetail }),
  setModelUnavailable: (modelUnavailable) => set({ modelUnavailable }),
  selectEntity: (selectedEntity) =>
    set({ selectedEntity, preview: null, message: null }),
  setForecast: (forecast) => set({ forecast }),
  setPreview: (preview) => set({ preview }),
  setMessage: (message) => set({ message }),
  setSearchState: ({ status, message, candidates, incumbentExports }) =>
    set({
      searchStatus: status,
      searchMessage: message,
      candidates,
      incumbentExports,
    }),
  beginSearch: (at, referenceMode) =>
    set((state) => ({
      searchStatus: 'searching',
      searchMessage: 'searching candidates…',
      searchStartedAt: at,
      referenceMode,
      heuristicReferenceExports: null,
      candidates: [],
      candidateForecasts:
        state.liveCandidate !== null &&
        state.candidateForecasts[state.liveCandidate.id] !== undefined
          ? { [state.liveCandidate.id]: state.candidateForecasts[state.liveCandidate.id]! }
          : {},
      incumbentExports: null,
      selectedCandidateId: null,
      modelUnavailable: false,
    })),
  upsertCandidate: (candidate) => {
    const current = get().candidates;
    const index = current.findIndex((entry) => entry.id === candidate.id);
    const next = current.slice();
    if (index >= 0) next[index] = candidate;
    else next.push(candidate);
    const incumbentExports =
      candidate.origin === 'incumbent' && candidate.rollout !== null
        ? candidate.rollout.exports
        : get().incumbentExports;
    set({ candidates: next, incumbentExports });
  },
  recordCandidateForecast: (candidateId, forecastExports) =>
    set((state) => ({
      candidateForecasts: { ...state.candidateForecasts, [candidateId]: forecastExports },
    })),
  setLiveCandidate: (liveCandidate) => set({ liveCandidate }),
  setHeuristicReference: (heuristicReferenceExports) => set({ heuristicReferenceExports }),
  selectCandidate: (selectedCandidateId) => set({ selectedCandidateId }),
  markCommandAccepted: (at) =>
    set({
      lastCommandAt: at,
      timeToFixSeconds: null,
      commitForecast: null,
    }),
  setTimeToFix: (timeToFixSeconds) => set({ timeToFixSeconds }),
  setCommitForecast: (commitForecast) => set({ commitForecast }),
  updateForecastActual: (tick, exports) => {
    const forecast = get().commitForecast;
    if (forecast === null || forecast.actualExports !== null) return;
    if (tick - forecast.startTick >= forecast.horizon) {
      set({
        commitForecast: {
          ...forecast,
          actualExports: exports - forecast.startExports,
        },
      });
    }
  },
  setChartData: ({ samples, markers, forecasts, referenceExportsPerMinute }) =>
    set({
      chartSamples: samples,
      chartMarkers: markers,
      chartForecasts: forecasts,
      referenceExportsPerMinute,
    }),
  showCommitBanner: (commitBanner) => set({ commitBanner }),
  updateCommitBannerChanges: (candidateId, changes) =>
    set((state) => {
      if (state.commitBanner === null || state.commitBanner.candidateId !== candidateId) {
        return {};
      }
      return { commitBanner: { ...state.commitBanner, changes } };
    }),
  clearCommitBanner: () => set({ commitBanner: null }),
  setCommitChanges: (commitChanges) => set({ commitChanges }),
  queueRewrite: (pending) =>
    set((state) => ({
      pendingRewrites: [
        ...state.pendingRewrites,
        {
          ...pending,
          number: state.rewrites.length + state.pendingRewrites.length + 1,
        },
      ],
    })),
  applyRewriteChange: (phrases, tick) =>
    set((state) => {
      const pending = state.pendingRewrites[0];
      if (pending === undefined) return {};
      const entry: RewriteEntry = {
        number: pending.number,
        candidateId: pending.candidateId,
        controllerId: pending.controllerId,
        secondsAfterMove: pending.secondsAfterMove,
        triggerKind: pending.triggerKind,
        crossingName: pending.crossingName,
        phrases: phrases.slice(),
        committedAt: pending.committedAt,
        tick,
      };
      return {
        pendingRewrites: state.pendingRewrites.slice(1),
        rewrites: [...state.rewrites, entry],
        candidateChanges: {
          ...state.candidateChanges,
          [pending.candidateId]: phrases.slice(),
        },
        commitBanner: {
          candidateId: pending.candidateId,
          origin: pending.origin,
          diagnosis: pending.diagnosis,
          providerLabel: pending.providerLabel,
          committedAt: pending.committedAt,
          changes: phrases.join(' · '),
          rewriteNumber: pending.number,
          secondsAfterMove: pending.secondsAfterMove,
          triggerKind: pending.triggerKind,
          crossingName: pending.crossingName,
          phrases: phrases.slice(),
        },
      };
    }),
  setRunLogCount: (runLogCount) => set({ runLogCount }),
  setReplayState: (replayStatus, replayMessage) => set({ replayStatus, replayMessage }),
  beginRound: () =>
    set({
      roundStatus: 'preparing',
      roundStartTick: null,
      roundEndTick: null,
      roundReferenceByWindow: null,
      roundUnchangedByWindow: null,
      roundInterventions: [],
      roundSummary: null,
      roundStartedAt: null,
      roundSearchInterventionId: null,
      liveCandidate: null,
      rewrites: [],
      pendingRewrites: [],
      candidateChanges: {},
    }),
  activateRound: ({ startTick, endTick, referenceByWindow, startedAt }) =>
    set({
      roundStatus: 'active',
      roundStartTick: startTick,
      roundEndTick: endTick,
      roundReferenceByWindow: referenceByWindow,
      roundUnchangedByWindow: referenceByWindow.slice(),
      roundInterventions: [],
      roundSummary: null,
      roundStartedAt: startedAt,
      roundSearchInterventionId: null,
      liveCandidate: null,
      rewrites: [],
      pendingRewrites: [],
      candidateChanges: {},
    }),
  recordRoundIntervention: (intervention) =>
    set((state) => ({
      roundInterventions: [...state.roundInterventions, intervention],
    })),
  setRoundUnchangedByWindow: (roundUnchangedByWindow) =>
    set({ roundUnchangedByWindow }),
  setRoundSearchInterventionId: (roundSearchInterventionId) =>
    set({ roundSearchInterventionId }),
  finishRound: (roundSummary) =>
    set({
      roundStatus: 'ended',
      roundSummary,
      roundSearchInterventionId: null,
    }),
  reset: () =>
    set({
      tick: 0,
      speed: 1,
      selectedEntity: { kind: 'crossing', id: 'bridge_central' },
      forecast: null,
      preview: null,
      message: null,
      searchStatus: 'idle',
      searchMessage: null,
      searchStartedAt: null,
      referenceMode: false,
      heuristicReferenceExports: null,
      candidates: [],
      candidateForecasts: {},
      liveCandidate: null,
      incumbentExports: null,
      selectedCandidateId: null,
      lastCommandAt: null,
      timeToFixSeconds: null,
      commitForecast: null,
      chartSamples: [],
      chartMarkers: [],
      chartForecasts: [],
      referenceExportsPerMinute: null,
      commitBanner: null,
      commitChanges: null,
      rewrites: [],
      pendingRewrites: [],
      candidateChanges: {},
      runLogCount: 0,
      replayStatus: 'idle',
      replayMessage: null,
      modelUnavailable: false,
      roundStatus: 'idle',
      roundStartTick: null,
      roundEndTick: null,
      roundReferenceByWindow: null,
      roundUnchangedByWindow: null,
      roundInterventions: [],
      roundSummary: null,
      roundStartedAt: null,
      roundSearchInterventionId: null,
    }),
}));
