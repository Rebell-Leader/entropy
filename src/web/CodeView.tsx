import { candidateModelLabel, candidateSource } from './candidate-utils';
import { useUiStore } from './store';

export function CodeView(): React.ReactElement | null {
  const candidates = useUiStore((state) => state.candidates);
  const selectedCandidateId = useUiStore((state) => state.selectedCandidateId);
  const selected =
    selectedCandidateId === null
      ? null
      : candidates.find((candidate) => candidate.id === selectedCandidateId) ?? null;
  if (selected === null) return null;
  const parent =
    selected.parentId === null
      ? null
      : candidates.find((candidate) => candidate.id === selected.parentId) ?? null;
  const parentSource =
    parent === null
      ? '(no parent candidate source)'
      : candidateSource(parent);

  return (
    <aside className="code-view">
      <div className="code-view-header">
        <strong>{selected.id}</strong>
        <span>{selected.origin}</span>
        <span>{candidateModelLabel(selected)}</span>
        <span>{selected.status}</span>
      </div>
      {selected.diagnosis !== null ? (
        <div className="code-diagnosis">
          <span className="tag">diagnosis</span> {selected.diagnosis}
        </div>
      ) : null}
      <div className="code-columns">
        <div className="code-column">
          <div className="code-label">
            candidate source {selected.controller.kind === 'policy' ? '(policy JSON)' : ''}
          </div>
          <pre>{candidateSource(selected)}</pre>
        </div>
        <div className="code-column">
          <div className="code-label">
            parent source {parent?.controller.kind === 'policy' ? '(policy JSON)' : ''}
          </div>
          <pre>{parentSource}</pre>
        </div>
      </div>
    </aside>
  );
}
