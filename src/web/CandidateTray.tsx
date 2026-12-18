import { useEffect, useState } from 'react';
import type { Candidate } from '../contracts';
import {
  candidateForecastLabel,
  candidateModelLabel,
  candidateReasonLabel,
  candidateTimingLabel,
  exportsForecastLabel,
  sortCandidatesForTray,
  sparklinePoints,
} from './candidate-utils';
import { useUiStore } from './store';

function statusClass(status: Candidate['status']): string {
  if (status === 'winner') return 'status-winner';
  if (status === 'invalid' || status === 'stale') return 'status-invalid';
  if (status === 'tie') return 'status-tie';
  return '';
}

function CandidateSparkline({
  candidate,
  incumbent,
}: {
  candidate: Candidate;
  incumbent: Candidate | null;
}): React.ReactElement | null {
  const series = candidate.rollout?.exportsByWindow ?? [];
  if (series.length === 0) return null;
  const incumbentSeries = incumbent?.rollout?.exportsByWindow ?? [];
  let max = 1;
  for (let i = 0; i < series.length; i++) max = Math.max(max, series[i]!);
  for (let i = 0; i < incumbentSeries.length; i++) max = Math.max(max, incumbentSeries[i]!);
  const width = 180;
  const height = 26;
  const candidatePoints = sparklinePoints(series, width, height, max);
  const incumbentPoints = sparklinePoints(incumbentSeries, width, height, max);
  return (
    <svg className="candidate-sparkline" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="forecast per 100 ticks">
      {incumbentPoints.length > 0 ? (
        <polyline
          points={incumbentPoints}
          fill="none"
          stroke="#64748b"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
      ) : null}
      <polyline points={candidatePoints} fill="none" stroke="#38bdf8" strokeWidth="1.6" />
    </svg>
  );
}

export function CandidateTray(): React.ReactElement {
  const candidates = useUiStore((state) => state.candidates);
  const incumbentExports = useUiStore((state) => state.incumbentExports);
  const searchStatus = useUiStore((state) => state.searchStatus);
  const searchMessage = useUiStore((state) => state.searchMessage);
  const searchStartedAt = useUiStore((state) => state.searchStartedAt);
  const lastCommandAt = useUiStore((state) => state.lastCommandAt);
  const referenceMode = useUiStore((state) => state.referenceMode);
  const heuristicReferenceExports = useUiStore((state) => state.heuristicReferenceExports);
  const selectedCandidateId = useUiStore((state) => state.selectedCandidateId);
  const selectCandidate = useUiStore((state) => state.selectCandidate);
  const commitForecast = useUiStore((state) => state.commitForecast);
  const commitChanges = useUiStore((state) => state.commitChanges);
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    setNow(performance.now());
    if (searchStatus !== 'searching') return;
    const timer = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(timer);
  }, [searchStatus, searchStartedAt]);

  const originAt = searchStartedAt ?? lastCommandAt;
  const secondsSinceCommand = originAt === null ? null : Math.max(0, (now - originAt) / 1000);
  const incumbent = candidates.find((candidate) => candidate.origin === 'incumbent') ?? null;
  const visibleCandidates = sortCandidatesForTray(
    candidates.filter((candidate) => candidate.origin !== 'incumbent'),
  );
  const referenceValue =
    heuristicReferenceExports !== null
      ? String(heuristicReferenceExports)
      : searchStatus === 'searching'
        ? '…'
        : 'unavailable';

  return (
    <section className="candidate-tray">
      <div className="tray-header">
        <strong>Candidate futures</strong>
        <span className={`search-status search-${searchStatus}`}>
          {searchStatus}
          {searchMessage === null ? '' : ` · ${searchMessage}`}
        </span>
        {referenceMode ? (
          <span className="reference-line">hand-written reference: {referenceValue}</span>
        ) : null}
      </div>
      <div className="candidate-list">
        {visibleCandidates.length === 0 ? (
          <div className="candidate-empty">
            Close a crossing or run a search to fill the tray.
          </div>
        ) : (
          visibleCandidates.map((candidate) => {
            const actual =
              commitForecast?.candidateId === candidate.id
                ? commitForecast.actualExports
                : null;
            const committedForecast =
              commitForecast?.candidateId === candidate.id
                ? commitForecast.forecastExports
                : null;
            return (
              <button
                key={candidate.id}
                type="button"
                className={`candidate-card ${statusClass(candidate.status)} ${
                  selectedCandidateId === candidate.id ? 'selected' : ''
                }`}
                onClick={() => selectCandidate(candidate.id)}
              >
                <div className="candidate-top">
                  <span className="origin">{candidate.origin}</span>
                  <span className="model">{candidateModelLabel(candidate)}</span>
                  <span className="status">{candidate.status}</span>
                </div>
                <div className="candidate-timing">
                  {candidateTimingLabel(candidate, secondsSinceCommand)}
                </div>
                <div className="candidate-diagnosis">
                  {candidate.diagnosis ??
                    (candidate.origin === 'heuristic'
                      ? 'Hand-written congestion baseline'
                      : candidate.origin === 'mutation'
                        ? 'Policy mutation'
                        : '—')}
                </div>
                {commitChanges !== null && commitChanges.candidateId === candidate.id ? (
                  <div className="candidate-changes">{commitChanges.changes}</div>
                ) : null}
                <CandidateSparkline candidate={candidate} incumbent={incumbent} />
                <div className="candidate-meta">
                  {actual !== null ? (
                    <span>
                      actual <strong>{actual}</strong> <span className="tag">live</span>
                    </span>
                  ) : committedForecast !== null ? (
                    <span>
                      forecast{' '}
                      <strong>
                        {exportsForecastLabel(committedForecast, incumbentExports)}
                      </strong>{' '}
                      <span className="tag">forecast</span>
                    </span>
                  ) : (
                    <span>
                      forecast{' '}
                      <strong>{candidateForecastLabel(candidate, incumbentExports)}</strong>{' '}
                      <span className="tag">forecast</span>
                    </span>
                  )}
                </div>
                {candidateReasonLabel(candidate).length > 0 ? (
                  <div className="candidate-reason">{candidateReasonLabel(candidate)}</div>
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
