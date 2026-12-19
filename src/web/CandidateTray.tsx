import { useEffect, useState } from 'react';
import type { Candidate } from '../contracts';
import {
  candidateCardForecastLabel,
  candidateDisplayStatus,
  candidateModelLabel,
  candidateReasonLabel,
  candidateStatusClass,
  candidateTimingLabel,
  sortCandidatesForTray,
  sparklinePoints,
} from './candidate-utils';
import { useUiStore } from './store';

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
          stroke="#8d9aac"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
      ) : null}
      <polyline points={candidatePoints} fill="none" stroke="#f97316" strokeWidth="1.6" />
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
  const candidateForecasts = useUiStore((state) => state.candidateForecasts);
  const liveCandidate = useUiStore((state) => state.liveCandidate);
  const selectedCandidateId = useUiStore((state) => state.selectedCandidateId);
  const selectCandidate = useUiStore((state) => state.selectCandidate);
  const commitForecast = useUiStore((state) => state.commitForecast);
  const commitChanges = useUiStore((state) => state.commitChanges);
  const candidateChanges = useUiStore((state) => state.candidateChanges);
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
  const trayCandidates = candidates.filter((candidate) => candidate.origin !== 'incumbent');
  if (
    liveCandidate !== null &&
    !trayCandidates.some((candidate) => candidate.id === liveCandidate.id)
  ) {
    trayCandidates.push(liveCandidate);
  }
  const visibleCandidates = sortCandidatesForTray(trayCandidates);
  const liveCandidateId = liveCandidate?.id ?? null;
  const referenceValue =
    heuristicReferenceExports !== null
      ? String(heuristicReferenceExports)
      : searchStatus === 'searching'
        ? '…'
        : 'unavailable';

  const collapsed = visibleCandidates.length === 0;

  return (
    <section className={`candidate-tray ${collapsed ? 'collapsed' : ''}`}>
      <div className="tray-header">
        <strong>Candidate futures</strong>
        <span className={`search-status search-${searchStatus}`}>
          {collapsed ? '· ' : ''}
          {searchStatus === 'stopped'
            ? (searchMessage ?? 'search stopped')
            : `${searchStatus}${searchMessage === null ? '' : ` · ${searchMessage}`}`}
        </span>
        {collapsed ? (
          <span className="tray-hint">Close a crossing or run a search to fill the tray.</span>
        ) : null}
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
            const displayStatus = candidateDisplayStatus(candidate, liveCandidateId);
            const actual =
              commitForecast?.candidateId === candidate.id
                ? commitForecast.actualExports
                : null;
            const forecastLabel = candidateCardForecastLabel(
              candidate,
              candidateForecasts,
              incumbentExports,
            );
            return (
              <button
                key={candidate.id}
                type="button"
                className={`candidate-card ${candidateStatusClass(displayStatus)} ${
                  selectedCandidateId === candidate.id ? 'selected' : ''
                }`}
                onClick={() => selectCandidate(candidate.id)}
              >
                <div className="candidate-top">
                  <span className="origin">{candidate.origin}</span>
                  <span className="model">{candidateModelLabel(candidate)}</span>
                  <span className="status">{displayStatus}</span>
                </div>
                <div className="candidate-timing">
                  {candidateTimingLabel(candidate, secondsSinceCommand)}
                </div>
                {candidateChanges[candidate.id] !== undefined &&
                candidateChanges[candidate.id]!.length > 0 ? (
                  <div className="candidate-changes">
                    {candidateChanges[candidate.id]!.join(' · ')}
                  </div>
                ) : commitChanges !== null && commitChanges.candidateId === candidate.id ? (
                  <div className="candidate-changes">{commitChanges.changes}</div>
                ) : null}
                <div className="candidate-diagnosis candidate-note">
                  {candidate.diagnosis !== null ? (
                    <>
                      <span className="model-note-label">model's note</span>{' '}
                      {candidate.diagnosis}
                    </>
                  ) : candidate.origin === 'heuristic' ? (
                    'Hand-written congestion baseline'
                  ) : candidate.origin === 'mutation' ? (
                    'Policy mutation'
                  ) : (
                    '—'
                  )}
                </div>
                <CandidateSparkline candidate={candidate} incumbent={incumbent} />
                <div className="candidate-meta">
                  {actual !== null ? (
                    <span>
                      actual <strong>{actual}</strong> <span className="tag">live</span>
                    </span>
                  ) : (
                    <span>
                      4-min forecast <strong>{forecastLabel}</strong>{' '}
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
