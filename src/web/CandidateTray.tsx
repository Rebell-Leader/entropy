import type { Candidate } from '../contracts';
import {
  candidateForecastLabel,
  candidateModelLabel,
  candidateReasonLabel,
} from './candidate-utils';
import { useUiStore } from './store';

function statusClass(status: Candidate['status']): string {
  if (status === 'winner') return 'status-winner';
  if (status === 'invalid' || status === 'stale') return 'status-invalid';
  if (status === 'tie') return 'status-tie';
  return '';
}

export function CandidateTray(): React.ReactElement {
  const candidates = useUiStore((state) => state.candidates);
  const incumbentExports = useUiStore((state) => state.incumbentExports);
  const searchStatus = useUiStore((state) => state.searchStatus);
  const searchMessage = useUiStore((state) => state.searchMessage);
  const selectedCandidateId = useUiStore((state) => state.selectedCandidateId);
  const selectCandidate = useUiStore((state) => state.selectCandidate);
  const commitForecast = useUiStore((state) => state.commitForecast);
  const visibleCandidates = candidates.filter((candidate) => candidate.origin !== 'incumbent');

  return (
    <section className="candidate-tray">
      <div className="tray-header">
        <strong>Candidate futures</strong>
        <span className={`search-status search-${searchStatus}`}>
          {searchStatus}
          {searchMessage === null ? '' : ` · ${searchMessage}`}
        </span>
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
                <div className="candidate-diagnosis">
                  {candidate.diagnosis ??
                    (candidate.origin === 'heuristic'
                      ? 'Hand-written congestion baseline'
                      : candidate.origin === 'mutation'
                        ? 'Policy mutation'
                        : '—')}
                </div>
                <div className="candidate-meta">
                  {actual !== null ? (
                    <span>
                      actual <strong>{actual}</strong> <span className="tag">live</span>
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
